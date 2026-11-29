import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import { AppText, Card, Icon, SegmentedControl } from '@/components';
import { foodRepository, getDb, healthQueries } from '@/db';
import type { FoodEntry } from '@/db/repositories/foodRepository';
import { useTheme } from '@/theme';

import {
  analyzeHeartMeals,
  byMealType,
  groupMeals,
  headlineOf,
  heartMealsCsv,
  lateMealEffect,
  MIN,
  MIN_MEALS_FOR_CORRELATION,
  strengthOf,
  topRises,
  WINDOW,
  type Correlation,
  type HeartMealAnalysis,
  type LateMealEffect,
  type MealTypeResponse,
} from './heartResponse';

/** Analisi sugli ultimi 30 giorni: oltre, la frequenza cardiaca non è conservata in dettaglio. */
const DAYS = 30;
const DAY = 24 * 60 * MIN;

async function loadData() {
  const db = await getDb();
  const to = Date.now();
  const from = to - DAYS * DAY;
  const [entries, hr, hrv, rhr] = await Promise.all([
    foodRepository.listBetween(db, from, to),
    healthQueries.metricSamples(db, 'heartRate', from + WINDOW.hrvBefore[0] * MIN, to),
    healthQueries.metricSamples(db, 'hrv', from + WINDOW.hrvBefore[0] * MIN, to),
    healthQueries.dailyMetric(db, 'restingHeartRate', from, to + DAY),
  ]);
  return { entries, hr, hrv, rhr: rhr.days };
}

interface View_ {
  a: HeartMealAnalysis;
  meals: MealTypeResponse[];
  late: LateMealEffect | null;
  entries: FoodEntry[];
}

/** "Cuore e pasti": cosa succede al cuore dopo mangiato, e da cosa dipende. Tutto sul telefono. */
export function HeartMealsSummary() {
  const { t, i18n } = useTranslation();
  // Chiavi composte a runtime (pasto, nutriente, direzione): fuori dal controllo dei tipi.
  const tt = t as unknown as (key: string, opts?: Record<string, unknown>) => string;
  const { colors, spacing, radius } = useTheme();
  const [data, setData] = useState<View_ | null>(null);
  const [target, setTarget] = useState<'hr' | 'hrv'>('hr');
  const [exporting, setExporting] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadData().then(({ entries, hr, hrv, rhr }) => {
        if (!active) return;
        const a = analyzeHeartMeals(entries, hr, hrv);
        setData({ a, meals: byMealType(a.responses), late: lateMealEffect(entries, rhr), entries });
      });
      return () => {
        active = false;
      };
    }, []),
  );

  // Segno "+" scritto a mano: il motore JS dell'iPhone ignora signDisplay di Intl.
  const num = useCallback(
    (n: number, digits = 1) => {
      const v = n.toLocaleString(i18n.language, {
        maximumFractionDigits: digits,
        minimumFractionDigits: 0,
      });
      return n > 0 && Number(n.toFixed(digits)) !== 0 ? `+${v}` : v;
    },
    [i18n.language],
  );

  const headline = useMemo(() => (data ? headlineOf(data.a, data.meals, data.late) : null), [data]);

  // Nessun pasto nel periodo: la scheda non serve.
  if (!data || !headline || !data.a.responses.length) return null;
  const { a, meals, late } = data;

  const headlineText = (() => {
    const p = headline.params;
    switch (headline.key) {
      case 'link':
        return tt(`food.heart.headline.link_${String(p.dir)}`, {
          nutrient: tt(`food.heart.nutrients.${String(p.nutrient)}`),
        });
      case 'late':
        return tt(`food.heart.headline.late_${String(p.dir)}`, {
          diff: num(Math.abs(Number(p.diff))),
        });
      case 'meal':
        return t('food.heart.headline.meal', {
          meal: tt(`food.meals.${String(p.meal)}`).toLowerCase(),
          delta: num(Number(p.delta)),
        });
      case 'few':
        return t('food.heart.headline.few', { min: MIN_MEALS_FOR_CORRELATION });
      default:
        return tt(`food.heart.headline.${headline.key}`, { delta: num(Number(p.delta)) });
    }
  })();

  const exportCsv = async () => {
    setExporting(true);
    const { entries, hr, hrv } = await loadData();
    const file = new File(Paths.cache, 'alba-pasti-battito.csv');
    try {
      if (file.exists) file.delete();
      file.create();
      file.write(heartMealsCsv(groupMeals(entries), hr, hrv));
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        UTI: 'public.comma-separated-values-text',
      });
    } finally {
      try {
        file.delete();
      } catch {
        // già eliminato
      }
      setExporting(false);
    }
  };

  const correlations = a.correlations.filter((c) => c.target === target);
  const enough = correlations.some((c) => c.confidence !== 'insufficient');
  const rises = topRises(a.responses);

  return (
    <Card style={{ gap: spacing.lg }}>
      {/* Intestazione */}
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: radius.md,
            backgroundColor: colors.primarySoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="waveform" color={colors.primary} size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="headline">{t('food.heart.summaryTitle')}</AppText>
          <AppText variant="caption" tone="textMuted">
            {t('food.heart.summarySub', { count: a.used })}
          </AppText>
        </View>
      </View>

      {/* Il risultato principale, a parole */}
      <AppText variant="body" style={{ fontWeight: '600' }}>
        {headlineText}
      </AppText>

      {a.used > 0 ? (
        <>
          {/* Due numeri chiave */}
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <StatTile
              label={t('food.heart.tileHr')}
              value={a.avgHrDelta != null ? `${num(a.avgHrDelta)}` : '—'}
              unit="bpm"
            />
            <StatTile
              label={t('food.heart.tileHrv')}
              value={a.avgHrvDelta != null ? `${num(a.avgHrvDelta)}` : '—'}
              unit="ms"
            />
          </View>
          <AppText variant="caption" tone="textMuted" style={{ marginTop: -spacing.sm }}>
            {t('food.heart.tileHint')}
          </AppText>

          {/* Per tipo di pasto */}
          {meals.length > 1 ? (
            <Section title={t('food.heart.byMealTitle')} hint={t('food.heart.byMealHint')}>
              <MealBars meals={meals} num={num} label={(m) => tt(`food.meals.${m}`)} />
            </Section>
          ) : null}

          {/* Cosa conta: legame tra nutrienti e risposta */}
          <Section title={t('food.heart.driversTitle')} hint={t('food.heart.driversHint')}>
            <SegmentedControl
              segments={[
                { value: 'hr', label: t('food.heart.target.hr') },
                { value: 'hrv', label: t('food.heart.target.hrv') },
              ]}
              value={target}
              onChange={setTarget}
            />
            {enough ? (
              correlations.map((c) => (
                <CorrelationRow
                  key={c.nutrient}
                  c={c}
                  label={capitalize(tt(`food.heart.nutrients.${c.nutrient}`))}
                  strength={tt(`food.heart.strength.${strengthOf(c.r)}`)}
                  direction={
                    c.r == null || strengthOf(c.r) === 'none'
                      ? null
                      : tt(`food.heart.direction.${target}_${c.r > 0 ? 'up' : 'down'}`, {
                          nutrient: tt(`food.heart.nutrients.${c.nutrient}`),
                        })
                  }
                  clear={c.confidence === 'clear'}
                  clearLabel={t('food.heart.clear')}
                  num={num}
                />
              ))
            ) : (
              <AppText variant="callout" tone="textMuted">
                {t('food.heart.needMore', {
                  min: MIN_MEALS_FOR_CORRELATION,
                  count: Math.max(...correlations.map((c) => c.n), 0),
                })}
              </AppText>
            )}
          </Section>

          {/* Cene tardive e battito a riposo del giorno dopo */}
          <Section title={t('food.heart.lateTitle')}>
            <AppText variant="callout">
              {late
                ? tt(`food.heart.lateBody_${late.diff >= 0 ? 'up' : 'down'}`, {
                    diff: num(Math.abs(late.diff)),
                    late: late.lateDays,
                    early: late.earlyDays,
                  })
                : t('food.heart.lateNeed')}
            </AppText>
          </Section>

          {/* Pasti con l'aumento maggiore */}
          {rises.length ? (
            <Section title={t('food.heart.topTitle')}>
              {rises.map((r) => (
                <View
                  key={r.event.at}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                >
                  <View style={{ flex: 1 }}>
                    <AppText variant="callout" numberOfLines={1}>
                      {r.event.names.join(', ')}
                    </AppText>
                    <AppText variant="caption" tone="textMuted">
                      {new Date(r.event.at).toLocaleString(i18n.language, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </AppText>
                  </View>
                  <AppText variant="callout" style={{ fontWeight: '700', color: colors.warning }}>
                    {`${num(r.hrDelta ?? 0)} bpm`}
                  </AppText>
                </View>
              ))}
            </Section>
          ) : null}
        </>
      ) : null}

      <AppText variant="caption" tone="textMuted">
        {t('food.heart.summaryNote')}
      </AppText>
      <Pressable
        onPress={() => void exportCsv()}
        disabled={exporting}
        accessibilityRole="button"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          alignSelf: 'flex-start',
        }}
      >
        <Icon name="share" color={colors.primary} size={16} />
        <AppText variant="callout" style={{ color: colors.primary, fontWeight: '600' }}>
          {exporting ? '…' : t('food.heart.export')}
        </AppText>
      </Pressable>
    </Card>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const { colors, spacing } = useTheme();
  return (
    <View
      style={{
        gap: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingTop: spacing.md,
      }}
    >
      <View>
        <AppText variant="callout" style={{ fontWeight: '700' }}>
          {title}
        </AppText>
        {hint ? (
          <AppText variant="caption" tone="textMuted">
            {hint}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function StatTile({ label, value, unit }: { label: string; value: string; unit: string }) {
  const { colors, spacing, radius } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.surfaceAlt,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 2,
      }}
    >
      <AppText variant="caption" tone="textMuted">
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <AppText variant="title">{value}</AppText>
        {value !== '—' ? (
          <AppText variant="caption" tone="textMuted">
            {unit}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/** Barre divergenti attorno allo zero: variazione media del battito per tipo di pasto. */
function MealBars({
  meals,
  num,
  label,
}: {
  meals: MealTypeResponse[];
  num: (n: number) => string;
  label: (meal: string) => string;
}) {
  const { colors, spacing } = useTheme();
  const [width, setWidth] = useState(0);
  const scale = Math.max(5, ...meals.map((m) => Math.abs(m.avgHrDelta)));
  return (
    <View style={{ gap: spacing.sm }}>
      {meals.map((m) => {
        const half = width / 2;
        const w = (Math.abs(m.avgHrDelta) / scale) * half;
        const up = m.avgHrDelta >= 0;
        return (
          <View
            key={m.meal}
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
          >
            <AppText variant="caption" style={{ width: 84 }} numberOfLines={1}>
              {label(m.meal)}
            </AppText>
            <View
              style={{ flex: 1, height: 14 }}
              onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            >
              {width > 0 ? (
                <Svg width={width} height={14}>
                  <Rect x={0} y={6} width={width} height={2} fill={colors.border} rx={1} />
                  <Rect
                    x={up ? half : half - w}
                    y={2}
                    width={Math.max(2, w)}
                    height={10}
                    rx={5}
                    fill={up ? colors.warning : colors.primary}
                  />
                  <Line
                    x1={half}
                    x2={half}
                    y1={0}
                    y2={14}
                    stroke={colors.textMuted}
                    strokeWidth={1}
                  />
                </Svg>
              ) : null}
            </View>
            <AppText variant="caption" style={{ width: 76, textAlign: 'right', fontWeight: '600' }}>
              {`${num(m.avgHrDelta)} bpm`}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

/** Forza del legame (−1…+1) con l'intervallo di confidenza, e una frase che lo spiega. */
function CorrelationRow({
  c,
  label,
  strength,
  direction,
  clear,
  clearLabel,
  num,
}: {
  c: Correlation;
  label: string;
  strength: string;
  direction: string | null;
  clear: boolean;
  clearLabel: string;
  num: (n: number, digits?: number) => string;
}) {
  const { colors, spacing, radius } = useTheme();
  const [width, setWidth] = useState(0);
  const x = (v: number) => ((v + 1) / 2) * width;
  const r = c.r ?? 0;
  const color = clear ? colors.primary : colors.textMuted;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <AppText variant="callout" style={{ flex: 1, fontWeight: '600' }}>
          {label}
        </AppText>
        {clear ? (
          <View
            style={{
              backgroundColor: colors.primarySoft,
              borderRadius: radius.sm,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            <AppText variant="caption" style={{ color: colors.primary, fontWeight: '700' }}>
              {clearLabel}
            </AppText>
          </View>
        ) : null}
        <AppText variant="caption" tone="textMuted">
          {`${strength} · r ${c.r != null ? num(r, 2) : '—'}`}
        </AppText>
      </View>
      <View style={{ height: 14 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && c.r != null ? (
          <Svg width={width} height={14}>
            <Rect x={0} y={5} width={width} height={4} rx={2} fill={colors.surfaceAlt} />
            {c.low != null && c.high != null ? (
              <Line
                x1={x(c.low)}
                x2={x(c.high)}
                y1={7}
                y2={7}
                stroke={color}
                strokeOpacity={0.35}
                strokeWidth={4}
                strokeLinecap="round"
              />
            ) : null}
            <Rect
              x={r >= 0 ? x(0) : x(r)}
              y={4}
              width={Math.max(2, Math.abs(x(r) - x(0)))}
              height={6}
              rx={3}
              fill={color}
            />
            <Line x1={x(0)} x2={x(0)} y1={0} y2={14} stroke={colors.textMuted} strokeWidth={1} />
          </Svg>
        ) : null}
      </View>
      {direction ? (
        <AppText variant="caption" tone="textMuted">
          {direction}
        </AppText>
      ) : null}
    </View>
  );
}
