import { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  TextInput,
  TurboModuleRegistry,
  UIManager,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { MAX_FONT_SCALE, useTheme } from '@/theme';

import { checkDate, isoToLocalDate, localIsoDate, type DateBounds } from '@/lib/time';

import { AppText } from './AppText';

type PickerModule = typeof import('@react-native-community/datetimepicker');

/**
 * Il selettore nativo esiste solo nelle build che lo includono (dalla 1.51.0). Con un
 * aggiornamento OTA su una build più vecchia il modulo manca: allora restano i tre campi.
 */
function loadNativePicker(): PickerModule | null {
  try {
    const available =
      Platform.OS === 'ios'
        ? UIManager.hasViewManagerConfig('RNDateTimePicker')
        : Platform.OS === 'android'
          ? TurboModuleRegistry.get('RNCDatePicker') != null
          : false;
    if (!available) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-community/datetimepicker') as PickerModule;
  } catch {
    return null;
  }
}

const nativePicker = loadNativePicker();

interface Props {
  label: string;
  /** YYYY-MM-DD oppure null. */
  value: string | null;
  onChange: (value: string | null) => void;
  /** Data minima "YYYY-MM-DD" (inclusa); predefinita 1900-01-01. */
  min?: string;
  /** Data massima "YYYY-MM-DD" (inclusa); predefinita oggi. */
  max?: string;
  /** Data proposta all'apertura quando il campo è vuoto; predefinita oggi (entro i limiti). */
  initial?: string;
}

/** Campo data: selettore nativo (rotelle su iOS, calendario su Android), altrimenti tre campi numerici. */
export function DateField(props: Props) {
  return nativePicker ? (
    <NativeDateField {...props} picker={nativePicker} />
  ) : (
    <TypedDateField {...props} />
  );
}

function bounds({ min, max }: Props): Required<DateBounds> {
  return { min: min ?? '1900-01-01', max: max ?? localIsoDate() };
}

function clamp(iso: string, b: Required<DateBounds>): string {
  return iso < b.min ? b.min : iso > b.max ? b.max : iso;
}

function NativeDateField(props: Props & { picker: PickerModule }) {
  const { label, value, onChange, initial, picker } = props;
  const { t, i18n } = useTranslation();
  const { colors, radius, spacing, scheme } = useTheme();
  const b = bounds(props);
  const [draft, setDraft] = useState<Date | null>(null);

  const start = () => isoToLocalDate(clamp(value ?? initial ?? localIsoDate(), b));
  const pretty = value
    ? isoToLocalDate(value).toLocaleDateString(i18n.language, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  const open = () => {
    if (Platform.OS === 'android') {
      picker.DateTimePickerAndroid.open({
        value: start(),
        mode: 'date',
        minimumDate: isoToLocalDate(b.min),
        maximumDate: isoToLocalDate(b.max),
        onChange: (event, date) => {
          if (event.type === 'set' && date) onChange(localIsoDate(date));
        },
      });
    } else {
      setDraft(start());
    }
  };

  const Picker = picker.default;

  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="callout" style={{ fontWeight: '600' }}>
        {label}
      </AppText>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${pretty ?? t('components.chooseDate')}`}
        style={{
          minHeight: 48,
          justifyContent: 'center',
          paddingHorizontal: spacing.md,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
        }}
      >
        <AppText tone={pretty ? 'text' : 'textMuted'} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {pretty ?? t('components.chooseDate')}
        </AppText>
      </Pressable>
      {value ? (
        <Pressable onPress={() => onChange(null)} accessibilityRole="button" hitSlop={8}>
          <AppText variant="caption" tone="primary">
            {t('components.clearDate')}
          </AppText>
        </Pressable>
      ) : null}

      <Modal
        visible={draft !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setDraft(null)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' }}
          onPress={() => setDraft(null)}
          accessibilityLabel={t('common.cancel')}
        />
        <View
          style={{
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.lg,
            borderTopRightRadius: radius.lg,
            paddingBottom: spacing.xl,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              padding: spacing.md,
            }}
          >
            <Pressable onPress={() => setDraft(null)} accessibilityRole="button" hitSlop={8}>
              <AppText tone="textMuted">{t('common.cancel')}</AppText>
            </Pressable>
            <AppText variant="callout" style={{ fontWeight: '600' }}>
              {label}
            </AppText>
            <Pressable
              onPress={() => {
                if (draft) onChange(localIsoDate(draft));
                setDraft(null);
              }}
              accessibilityRole="button"
              hitSlop={8}
            >
              <AppText tone="primary" style={{ fontWeight: '600' }}>
                {t('common.done')}
              </AppText>
            </Pressable>
          </View>
          {draft ? (
            <Picker
              value={draft}
              mode="date"
              display="spinner"
              locale={i18n.language}
              themeVariant={scheme}
              minimumDate={isoToLocalDate(b.min)}
              maximumDate={isoToLocalDate(b.max)}
              onChange={(_, date) => date && setDraft(date)}
              style={{ alignSelf: 'center' }}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

/** Ripiego senza modulo nativo: giorno / mese / anno come campi numerici. */
function TypedDateField(props: Props) {
  const { label, value, onChange } = props;
  const { t, i18n } = useTranslation();
  const { colors, radius, spacing, typography } = useTheme();
  const b = bounds(props);
  const [y0, m0, d0] = value?.split('-') ?? [];
  const [day, setDay] = useState(d0 ?? '');
  const [month, setMonth] = useState(m0 ?? '');
  const [year, setYear] = useState(y0 ?? '');
  const [error, setError] = useState<string | null>(null);

  const fmt = (iso: string) => isoToLocalDate(iso).toLocaleDateString(i18n.language);

  const commit = (d: string, m: string, y: string) => {
    if (!d && !m && !y) {
      setError(null);
      onChange(null);
      return;
    }
    const res = checkDate(d, m, y, b);
    if (res.error === null) {
      setError(null);
      onChange(res.iso);
      return;
    }
    setError(
      res.error === 'tooEarly'
        ? t('components.dateTooEarly', { date: fmt(b.min) })
        : res.error === 'tooLate'
          ? t('components.dateTooLate', { date: fmt(b.max) })
          : t('components.dateInvalid'),
    );
  };

  const field = (
    val: string,
    set: (v: string) => void,
    placeholder: string,
    a11y: string,
    max: number,
    width: number,
  ) => (
    <TextInput
      value={val}
      onChangeText={(v) => {
        const clean = v.replace(/\D/g, '').slice(0, max);
        set(clean);
      }}
      onEndEditing={() => commit(day, month, year)}
      keyboardType="number-pad"
      placeholder={placeholder}
      placeholderTextColor={colors.textMuted}
      accessibilityLabel={`${label}, ${a11y}`}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[
        typography.body,
        {
          width,
          textAlign: 'center',
          color: colors.text,
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.border,
          borderRadius: radius.md,
          minHeight: 48,
        },
      ]}
    />
  );

  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="callout" style={{ fontWeight: '600' }}>
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        {field(day, setDay, t('components.dd'), t('components.day'), 2, 64)}
        <AppText tone="textMuted">/</AppText>
        {field(month, setMonth, t('components.mm'), t('components.month'), 2, 64)}
        <AppText tone="textMuted">/</AppText>
        {field(year, setYear, t('components.yyyy'), t('components.year'), 4, 88)}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
