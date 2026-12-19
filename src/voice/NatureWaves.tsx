import { Component, type ReactNode, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

import {
  HILLS_DAY,
  HILLS_NIGHT,
  HILL_SHAPES,
  HORIZON,
  SKY_DAY,
  SKY_NIGHT,
  hillPath,
  stars,
  sunCenterY,
  sunriseProgress,
} from './sunrise';
import {
  WAVE_COLORS,
  WAVE_LINES,
  type WaveMode,
  baseAmplitude,
  smoothLevel,
  syntheticSpeech,
  wavePath,
  waveSpeed,
} from './waves';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Colore di fondo sotto l'animazione: il prugna scuro delle colline in primo piano. */
export const WAVES_BACKGROUND = '#1A1220';

/** Altezza del fascio di righe (frazione dell'altezza), sopra le colline. */
const LINES_CENTER = 0.4;

/** Righe con un alone largo e tenue dietro, per dare profondità. */
const GLOW_LINES = [1, 2, 3];

interface Props {
  mode: WaveMode;
  /**
   * Volume della voce 0…1 scritto da fuori (anche 10 volte al secondo, senza re-render);
   * -1 = volume sconosciuto, le onde simulano il parlato.
   */
  level: SharedValue<number>;
  /** Microfono spento o errore: righe calme e spente. */
  dimmed?: boolean;
}

/**
 * Animazione a tutto schermo della modalità vocale: un'alba. All'apertura è ancora notte; in
 * circa 40 secondi un sole grande e sfumato sorge dietro colline nei colori del cielo, mentre
 * righe chiare ondeggiano al suono della voce. Decorativa: niente tocchi, niente VoiceOver.
 * Con "Riduci movimento" il sole è già sorto e le righe si muovono appena.
 */
export function NatureWaves({ mode, level, dimmed = false }: Props) {
  const reduceMotion = useReducedMotion();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const width = useSharedValue(0);
  const height = useSharedValue(0);
  const time = useSharedValue(0);
  /** Fase accumulata (velocità × tempo): cambiando velocità le onde non fanno salti. */
  const phase = useSharedValue(0);
  const smooth = useSharedValue(0);
  const amp = useSharedValue(baseAmplitude('idle'));
  const speed = useSharedValue(waveSpeed('idle'));
  /** Alba 0…1 (notte → mattino). */
  const dawn = useSharedValue(reduceMotion ? 1 : 0);
  const modeValue = useSharedValue<WaveMode>(mode);
  const dimValue = useSharedValue(dimmed ? 1 : 0);

  useEffect(() => {
    modeValue.value = dimmed ? 'idle' : mode;
    dimValue.value = dimmed ? 1 : 0;
  }, [mode, dimmed, modeValue, dimValue]);

  useFrameCallback((frame) => {
    const dt = Math.min(0.1, (frame.timeSincePreviousFrame ?? 16) / 1000);
    time.value += dt;
    dawn.value = reduceMotion ? 1 : sunriseProgress(time.value);
    const m = modeValue.value;
    const raw = level.value;
    // Volume sconosciuto mentre il coach parla: sillabe simulate.
    const target =
      m === 'speaking' && raw < 0
        ? syntheticSpeech(time.value)
        : m === 'speaking' || m === 'listening'
          ? Math.max(0, raw)
          : 0;
    smooth.value = smoothLevel(smooth.value, target, dt);
    const gain = m === 'speaking' ? 0.75 : 0.55;
    const goalAmp = Math.min(1, baseAmplitude(m) + smooth.value * gain) * (reduceMotion ? 0.5 : 1);
    // Passaggi morbidi tra uno stato e l'altro.
    amp.value += (goalAmp - amp.value) * (1 - Math.exp(-6 * dt));
    const goalSpeed = waveSpeed(m) * (reduceMotion ? 0.3 : 1);
    speed.value += (goalSpeed - speed.value) * (1 - Math.exp(-3 * dt));
    phase.value += speed.value * dt;
  });

  // Il mattino (cielo e colline chiari) appare sopra la notte man mano che il sole sale.
  const dayStyle = useAnimatedStyle(() => ({ opacity: dawn.value }));
  const sunStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sunCenterY(dawn.value, height.value) - height.value * 0.5 }],
  }));
  // L'alone del sole respira con la voce.
  const haloStyle = useAnimatedStyle(() => ({
    opacity: (0.7 + 0.3 * smooth.value) * (1 - dimValue.value * 0.3),
    transform: [
      { translateY: sunCenterY(dawn.value, height.value) - height.value * 0.5 },
      { scale: 1 + 0.15 * smooth.value },
    ],
  }));
  const linesStyle = useAnimatedStyle(() => ({ opacity: 1 - dimValue.value * 0.55 }));

  const { width: w, height: h } = size;
  const hills = useMemo(() => [0, 1, 2].map((i) => hillPath(i, w, h)), [w, h]);
  const starList = useMemo(() => stars(w, h), [w, h]);
  const sunR = w * 0.32;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => {
        const { width: lw, height: lh } = e.nativeEvent.layout;
        width.set(lw);
        height.set(lh);
        setSize({ width: lw, height: lh });
      }}
    >
      {w > 0 ? (
        <>
          {/* Cielo di notte con le stelle, e sopra il cielo del mattino che si accende. */}
          <Sky id="night" colors={SKY_NIGHT} w={w} h={h} starList={starList} />
          <Animated.View style={[StyleSheet.absoluteFill, dayStyle]}>
            <Sky id="day" colors={SKY_DAY} w={w} h={h} />
          </Animated.View>

          {/* Alone largo, poi il sole: un globo di luce sfumato, senza bordo netto. */}
          <Animated.View style={[StyleSheet.absoluteFill, haloStyle]}>
            <Svg width={w} height={h}>
              <Defs>
                <RadialGradient id="halo" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
                  <Stop offset="0" stopColor="#FFD696" stopOpacity="0.55" />
                  <Stop offset="0.35" stopColor="#FFAA6E" stopOpacity="0.22" />
                  <Stop offset="1" stopColor="#FF9664" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx={w / 2} cy={h / 2} r={w * 0.85} fill="url(#halo)" />
            </Svg>
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, sunStyle]}>
            <Svg width={w} height={h}>
              <Defs>
                <RadialGradient id="sun" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
                  <Stop offset="0" stopColor="#FFF8E2" stopOpacity="1" />
                  <Stop offset="0.38" stopColor="#FFE9BE" stopOpacity="1" />
                  <Stop offset="0.62" stopColor="#FFD696" stopOpacity="0.7" />
                  <Stop offset="1" stopColor="#FFB478" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx={w / 2} cy={h / 2} r={sunR} fill="url(#sun)" />
            </Svg>
          </Animated.View>

          {/* Righe della voce. */}
          <Animated.View style={[StyleSheet.absoluteFill, linesStyle]}>
            <Svg width={w} height={h}>
              <Defs>
                {WAVE_COLORS.map((color, i) => (
                  // userSpaceOnUse: con una riga quasi piatta il riquadro avrebbe altezza zero.
                  <LinearGradient
                    key={color}
                    id={`line${i}`}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1="0"
                    x2={w}
                    y2="0"
                  >
                    <Stop offset="0" stopColor={color} stopOpacity="0" />
                    <Stop offset="0.22" stopColor={color} stopOpacity="0.5" />
                    <Stop offset="0.5" stopColor={color} stopOpacity="1" />
                    <Stop offset="0.78" stopColor={color} stopOpacity="0.5" />
                    <Stop offset="1" stopColor={color} stopOpacity="0" />
                  </LinearGradient>
                ))}
              </Defs>
              {GLOW_LINES.map((i) => (
                <WaveLine
                  key={`glow${i}`}
                  index={i}
                  stroke={`url(#line${i})`}
                  strokeWidth={9}
                  opacity={0.14}
                  {...{ width, height, phase, amp, smooth }}
                />
              ))}
              {WAVE_COLORS.map((color, i) => (
                <WaveLine
                  key={color}
                  index={i}
                  stroke={`url(#line${i})`}
                  strokeWidth={i === Math.floor(WAVE_LINES / 2) ? 2.2 : 1.3}
                  opacity={0.95}
                  {...{ width, height, phase, amp, smooth }}
                />
              ))}
            </Svg>
          </Animated.View>

          {/* Colline sfumate: di notte più scure, al mattino nei colori del cielo. */}
          <Hills id="hn" colors={HILLS_NIGHT} hills={hills} w={w} h={h} />
          <Animated.View style={[StyleSheet.absoluteFill, dayStyle]}>
            <Hills id="hd" colors={HILLS_DAY} hills={hills} w={w} h={h} />
          </Animated.View>

          {/* Fondo scuro sotto e velo in alto: testi e bottoni restano leggibili. */}
          <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#0A0E1E" stopOpacity="0.45" />
                <Stop offset="0.17" stopColor="#0A0E1E" stopOpacity="0" />
                <Stop offset={HORIZON + 0.07} stopColor="#1A0E16" stopOpacity="0" />
                <Stop offset={HORIZON + 0.23} stopColor="#1A0E16" stopOpacity="0.78" />
                <Stop offset="1" stopColor="#120A10" stopOpacity="0.95" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={w} height={h} fill="url(#scrim)" />
          </Svg>
        </>
      ) : null}
    </View>
  );
}

/**
 * L'animazione è solo decorativa: se qualcosa va storto nel disegno resta il fondo scuro e la
 * conversazione continua, invece di chiudere l'app.
 */
export class WavesBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Cielo: sfumatura verticale fino all'orizzonte, con qualche macchia di colore (mesh). */
function Sky({
  id,
  colors,
  w,
  h,
  starList,
}: {
  id: string;
  colors: readonly [string, string, string];
  w: number;
  h: number;
  starList?: { x: number; y: number }[];
}) {
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors[0]} />
          <Stop offset={HORIZON * 0.55} stopColor={colors[1]} />
          <Stop offset={HORIZON} stopColor={colors[2]} />
          <Stop offset="1" stopColor={colors[2]} />
        </LinearGradient>
        <RadialGradient id={`${id}m1`} cx="0.2" cy="0.12" rx="0.9" ry="0.4">
          <Stop offset="0" stopColor="#4A4680" stopOpacity="0.45" />
          <Stop offset="1" stopColor="#4A4680" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id={`${id}m2`} cx="0.85" cy="0.22" rx="0.8" ry="0.35">
          <Stop offset="0" stopColor="#C47896" stopOpacity="0.3" />
          <Stop offset="1" stopColor="#C47896" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id={`${id}m3`} cx="0.75" cy="0.48" rx="0.75" ry="0.3">
          <Stop offset="0" stopColor="#FAD28C" stopOpacity="0.3" />
          <Stop offset="1" stopColor="#FAD28C" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width={w} height={h} fill={`url(#${id}sky)`} />
      <Rect x="0" y="0" width={w} height={h} fill={`url(#${id}m1)`} />
      <Rect x="0" y="0" width={w} height={h} fill={`url(#${id}m2)`} />
      <Rect x="0" y="0" width={w} height={h} fill={`url(#${id}m3)`} />
      {starList?.map((s, i) => (
        <Circle key={i} cx={s.x} cy={s.y} r={0.7} fill="#FFFAEB" opacity={0.25 + (i % 3) * 0.12} />
      ))}
    </Svg>
  );
}

/**
 * Tre colline dal bordo morbido: ogni collina sfuma verso l'alto con un gradiente (niente filtri
 * SVG, che su iPhone potevano far chiudere l'app), con una nebbia chiara tra la prima e la seconda.
 */
function Hills({
  id,
  colors,
  hills,
  w,
  h,
}: {
  id: string;
  colors: readonly [string, string, string];
  hills: string[];
  w: number;
  h: number;
}) {
  return (
    <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
      <Defs>
        {HILL_SHAPES.map((shape, i) => {
          const base = h * (HORIZON + shape.base);
          const amp = h * shape.amp;
          return (
            <LinearGradient
              key={i}
              id={`${id}fill${i}`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={base - amp * 1.3}
              x2="0"
              y2={base + amp * 1.3 + 14}
            >
              <Stop offset="0" stopColor={colors[i]} stopOpacity="0" />
              <Stop offset="0.45" stopColor={colors[i]} stopOpacity={i === 2 ? 0.85 : 0.7} />
              <Stop offset="1" stopColor={colors[i]} stopOpacity={i === 2 ? 1 : 0.95} />
            </LinearGradient>
          );
        })}
        <LinearGradient id={`${id}mist`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFE1C8" stopOpacity="0" />
          <Stop offset="0.5" stopColor="#FFE1C8" stopOpacity="0.3" />
          <Stop offset="1" stopColor="#FFE1C8" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Path d={hills[0]} fill={`url(#${id}fill0)`} />
      <Rect x="0" y={h * HORIZON - 10} width={w} height={70} fill={`url(#${id}mist)`} />
      <Path d={hills[1]} fill={`url(#${id}fill1)`} />
      <Path d={hills[2]} fill={`url(#${id}fill2)`} />
    </Svg>
  );
}

function WaveLine({
  index,
  stroke,
  strokeWidth,
  opacity,
  width,
  height,
  phase,
  amp,
  smooth,
}: {
  index: number;
  stroke: string;
  strokeWidth: number;
  opacity: number;
  width: SharedValue<number>;
  height: SharedValue<number>;
  phase: SharedValue<number>;
  amp: SharedValue<number>;
  smooth: SharedValue<number>;
}) {
  const animatedProps = useAnimatedProps(() => ({
    d: wavePath(
      index,
      WAVE_LINES,
      width.value,
      height.value,
      phase.value,
      amp.value,
      smooth.value,
      LINES_CENTER,
    ),
  }));
  return (
    <AnimatedPath
      animatedProps={animatedProps}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeOpacity={opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}
