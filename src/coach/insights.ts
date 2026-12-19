import { valueOn, windowAverage, windowRange } from '@/health/dailyStats';
import { SleepStage, type StageInterval } from '@/sources/model';
import { stageMinutes } from '@/sources/sleep';

/**
 * Osservazioni già "digerite" per il coach: confronti con la media personale, direzione,
 * giudizio e un focus consigliato. I modelli piccoli sul telefono non sanno ragionare sui numeri
 * (e non hanno tool): l'app fa i conti, il modello deve solo spiegarli e consigliare.
 * Frasi in inglese come il resto del system prompt; il coach risponde nella lingua dell'utente.
 */

export interface DailyPoint {
  day: string; // YYYY-MM-DD locale
  value: number;
}

export interface InsightNight {
  day: string;
  asleepMin: number;
  stages: StageInterval[];
}

export interface InsightInput {
  today: string; // YYYY-MM-DD locale
  steps?: DailyPoint[];
  activeEnergy?: DailyPoint[];
  restingHeartRate?: DailyPoint[];
  hrv?: DailyPoint[];
  weight?: DailyPoint[];
  nights?: InsightNight[];
  workouts7?: number;
  workouts30?: number;
}

export interface Insights {
  /** Osservazioni in ordine di importanza. */
  lines: string[];
  /** Area su cui concentrarsi, con il motivo (null se va tutto bene o mancano dati). */
  focus: string | null;
  /** Serie compatte degli ultimi giorni (per rispondere a "come ho dormito questa settimana"). */
  recent: string[];
}

const int = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (a: number, b: number) => Math.round(((a - b) / Math.abs(b)) * 100);

export function hm(min: number): string {
  const m = Math.round(min);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

function daysBefore(today: string, n: number): string {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() - n);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

/**
 * Medie a 7 e 30 giorni con le regole comuni (src/health/dailyStats.ts): giorni completi prima
 * di oggi, solo i giorni con dati. Come la schermata Oggi.
 */
function windows(type: string, points: DailyPoint[], today: string) {
  const w7 = windowAverage(type, points, today, 7);
  const w30 = windowAverage(type, points, today, 30);
  return {
    a7: w7.avg,
    a30: w30.avg,
    days7: w7.daysWithData,
    days30: w30.daysWithData,
    today: valueOn(points, today),
  };
}

function change(a7: number, a30: number, unit: string, relative: boolean) {
  const d = a7 - a30;
  if (relative) {
    const p = pct(a7, a30);
    if (Math.abs(p) < 5) return { text: 'in line with your 30-day average', delta: p };
    return { text: `${Math.abs(p)}% ${p > 0 ? 'above' : 'below'} your 30-day average`, delta: p };
  }
  const r = Math.round(d * 10) / 10;
  if (Math.abs(r) < 1) return { text: 'in line with your 30-day average', delta: r };
  return {
    text: `${Math.abs(r)} ${unit} ${r > 0 ? 'above' : 'below'} your 30-day average`,
    delta: r,
  };
}

interface Candidate {
  score: number;
  area: string;
  reason: string;
}

export function buildInsights(input: InsightInput): Insights {
  const { today } = input;
  const lines: string[] = [];
  const recent: string[] = [];
  const focus: Candidate[] = [];

  // Sonno
  const nights = (input.nights ?? []).filter((n) => n.day <= today);
  if (nights.length) {
    const week = nights.filter((n) => n.day >= windowRange('sleep', today, 7).from);
    const last = nights.at(-1)!;
    const points = nights.map((n) => ({ day: n.day, value: n.asleepMin }));
    const a7 = windowAverage('sleep', points, today, 7).avg;
    const w30 = windowAverage('sleep', points, today, 30);
    const a30 = w30.avg;
    // La notte appena finita è quella con risveglio oggi. Se non c'è ancora (il Watch la invia ad
    // Apple Salute dopo il risveglio, a volte più tardi), l'ultima registrata NON è "stanotte".
    const parts = [
      last.day === today
        ? `last night (${last.day}) ${hm(last.asleepMin)} asleep`
        : `last night is not in the health data yet (the watch may not have synced it): do not describe an older night as last night; most recent recorded night woke up on ${last.day}, ${hm(last.asleepMin)} asleep`,
    ];
    const st = stageMinutes(last.stages);
    const deep = st[SleepStage.Deep];
    const rem = st[SleepStage.REM];
    if (deep != null || rem != null) {
      parts.push(
        [deep != null ? `deep ${hm(deep)}` : null, rem != null ? `REM ${hm(rem)}` : null]
          .filter(Boolean)
          .join(', '),
      );
    }
    if (a7 != null && week.length >= 3) {
      let s = `average ${hm(a7)} over the last ${week.length} nights`;
      if (a30 != null && w30.daysWithData > week.length) {
        const d = Math.round(a7 - a30);
        s +=
          Math.abs(d) < 10
            ? ', in line with your 30-night average'
            : `, ${Math.abs(d)} min ${d > 0 ? 'more' : 'less'} than your 30-night average (${hm(a30)})`;
      }
      parts.push(s);
      const short = week.filter((n) => n.asleepMin < 360).length;
      if (short) parts.push(`${short} of the last ${week.length} nights under 6 h`);
      if (a7 < 420) {
        focus.push({
          score: (420 - a7) / 30 + short,
          area: 'sleep',
          reason: `average sleep ${hm(a7)}, below the 7–9 h recommended for adults`,
        });
      }
    }
    lines.push(`Sleep: ${parts.join('; ')}. Adults need 7–9 h.`);
    recent.push(
      `Sleep per night, oldest to newest: ${week.map((n) => `${n.day.slice(5)} ${hm(n.asleepMin)}`).join(', ')}`,
    );
  }

  // Passi
  if (input.steps?.length) {
    const w = windows('steps', input.steps, today);
    const { a7, a30 } = w;
    if (a7 != null) {
      let s = `Steps: ${int(a7)}/day on average over the 7 complete days before today${w.days7 < 7 ? ` (${w.days7} days with data)` : ''}`;
      if (a30 != null && w.days30 > w.days7) {
        const c = change(a7, a30, 'steps', true);
        s += `, ${c.text}`;
        if (c.delta <= -15) {
          focus.push({
            score: Math.abs(c.delta) / 10,
            area: 'movement',
            reason: `steps ${c.text}`,
          });
        }
      }
      if (w.today != null) s += `; today so far ${int(w.today)} (partial, the day is not over)`;
      lines.push(`${s}.`);
      if (a7 < 6000) {
        focus.push({
          score: (6000 - a7) / 1000,
          area: 'movement',
          reason: `only ${int(a7)} steps/day on average`,
        });
      }
    }
    recent.push(
      `Steps per day, last 7 days: ${input.steps
        .filter((p) => p.day >= daysBefore(today, 7))
        .map((p) => `${p.day.slice(5)} ${int(p.value)}${p.day === today ? ' (partial)' : ''}`)
        .join(', ')}`,
    );
  }

  // Calorie attive
  if (input.activeEnergy?.length) {
    const w = windows('activeEnergy', input.activeEnergy, today);
    const { a7, a30 } = w;
    if (a7 != null) {
      let s = `Active energy: ${int(a7)} kcal/day on average over the 7 complete days before today${w.days7 < 7 ? ` (${w.days7} days with data)` : ''}`;
      if (a30 != null && w.days30 > w.days7) s += `, ${change(a7, a30, 'kcal', true).text}`;
      if (w.today != null) s += `; today so far ${int(w.today)} kcal (partial)`;
      lines.push(`${s}.`);
    }
  }

  // Frequenza a riposo (più bassa = meglio)
  if (input.restingHeartRate?.length) {
    const { a7, a30 } = windows('restingHeartRate', input.restingHeartRate, today);
    if (a7 != null && a30 != null) {
      const c = change(a7, a30, 'bpm', false);
      lines.push(
        `Resting heart rate: ${Math.round(a7)} bpm over the 7 complete days before today, ${c.text}${c.delta >= 3 ? ' (a rise can mean fatigue, stress, illness or poor recovery)' : c.delta <= -2 ? ' (a good sign of fitness and recovery)' : ''}.`,
      );
      if (c.delta >= 3) {
        focus.push({
          score: c.delta / 1.5,
          area: 'recovery',
          reason: `resting heart rate ${c.text}`,
        });
      }
    }
  }

  // HRV (più alta = meglio)
  if (input.hrv?.length) {
    const { a7, a30 } = windows('hrv', input.hrv, today);
    if (a7 != null && a30 != null) {
      const c = change(a7, a30, 'ms', true);
      lines.push(
        `HRV: ${Math.round(a7)} ms over the 7 complete days before today, ${c.text}${c.delta <= -10 ? ' (lower HRV usually means more stress or less recovery)' : c.delta >= 10 ? ' (a sign of good recovery)' : ''}.`,
      );
      if (c.delta <= -10) {
        focus.push({ score: Math.abs(c.delta) / 5, area: 'recovery', reason: `HRV ${c.text}` });
      }
    }
  }

  // Peso
  if (input.weight?.length && input.weight.length >= 2) {
    const first = input.weight[0]!;
    const last = input.weight.at(-1)!;
    const d = Math.round((last.value - first.value) * 10) / 10;
    lines.push(
      `Weight: ${last.value.toFixed(1)} kg on ${last.day}${Math.abs(d) >= 0.3 ? `, ${d > 0 ? '+' : ''}${d} kg since ${first.day}` : ', stable over the last 30 days'}.`,
    );
  }

  // Allenamenti
  if (input.workouts30) {
    const perWeek = (input.workouts30 / 30) * 7;
    lines.push(
      `Workouts: ${input.workouts7 ?? 0} in the last 7 days (usual: about ${perWeek.toFixed(1)} per week).`,
    );
  }

  const best = focus.sort((a, b) => b.score - a.score)[0];
  return {
    lines,
    focus: best ? `${best.area} — ${best.reason}` : null,
    recent,
  };
}
