import { useEffect, useState } from 'react';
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
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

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

/** Sfondo: bosco di notte, dal verde profondo al quasi nero. */
export const WAVES_BACKGROUND = '#0B1913';

/** Righe con un alone largo e tenue dietro, per dare profondità. */
const GLOW_LINES = [2, 4, 6];

interface Props {
  mode: WaveMode;
  /**
   * Volume della voce 0…1 scritto da fuori (anche 10 volte al secondo, senza re-render);
   * -1 = volume sconosciuto, le onde simulano il parlato.
   */
  level: SharedValue<number>;
  /** Microfono spento o errore: onde calme e spente. */
  dimmed?: boolean;
}

/**
 * Animazione a tutto schermo della modalità vocale: righe orizzontali verdi che ondeggiano al
 * suono della voce, con sfumature da muschio a foglia giovane su uno sfondo di bosco.
 * Decorativa: niente tocchi, niente lettura per VoiceOver.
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
  const modeValue = useSharedValue<WaveMode>(mode);
  const dimValue = useSharedValue(dimmed ? 1 : 0);

  useEffect(() => {
    modeValue.value = dimmed ? 'idle' : mode;
    dimValue.value = dimmed ? 1 : 0;
  }, [mode, dimmed, modeValue, dimValue]);

  useFrameCallback((frame) => {
    const dt = Math.min(0.1, (frame.timeSincePreviousFrame ?? 16) / 1000);
    time.value += dt;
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

  const glowStyle = useAnimatedStyle(() => ({
    opacity: (0.35 + smooth.value * 0.65) * (1 - dimValue.value * 0.6),
    transform: [{ scaleY: 0.8 + smooth.value * 0.5 }],
  }));
  const linesStyle = useAnimatedStyle(() => ({ opacity: 1 - dimValue.value * 0.55 }));

  const { width: w, height: h } = size;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => {
        const { width: lw, height: lh } = e.nativeEvent.layout;
        width.value = lw;
        height.value = lh;
        setSize({ width: lw, height: lh });
      }}
    >
      {w > 0 ? (
        <>
          <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#0A1611" />
                <Stop offset="0.5" stopColor="#10271D" />
                <Stop offset="1" stopColor="#07110C" />
              </LinearGradient>
              <RadialGradient id="moon" cx="0.5" cy="0" rx="0.8" ry="0.45">
                <Stop offset="0" stopColor="#9FD8B8" stopOpacity="0.16" />
                <Stop offset="1" stopColor="#9FD8B8" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width={w} height={h} fill="url(#bg)" />
            <Rect x="0" y="0" width={w} height={h} fill="url(#moon)" />
          </Svg>

          {/* Alone che respira con la voce, dietro le righe. */}
          <Animated.View style={[StyleSheet.absoluteFill, glowStyle]}>
            <Svg width={w} height={h}>
              <Defs>
                <RadialGradient id="glow" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
                  <Stop offset="0" stopColor="#7CC4A4" stopOpacity="0.32" />
                  <Stop offset="0.55" stopColor="#3F8A6A" stopOpacity="0.1" />
                  <Stop offset="1" stopColor="#3F8A6A" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Ellipse cx={w / 2} cy={h / 2} rx={w * 0.75} ry={h * 0.28} fill="url(#glow)" />
            </Svg>
          </Animated.View>

          <Animated.View style={[StyleSheet.absoluteFill, linesStyle]}>
            <Svg width={w} height={h}>
              <Defs>
                {WAVE_COLORS.map((color, i) => (
                  // userSpaceOnUse: con una riga quasi piatta il riquadro avrebbe altezza zero.
                  <LinearGradient
                    key={color + i}
                    id={`line${i}`}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1="0"
                    x2={w}
                    y2="0"
                  >
                    <Stop offset="0" stopColor={color} stopOpacity="0" />
                    <Stop offset="0.22" stopColor={color} stopOpacity="0.45" />
                    <Stop offset="0.5" stopColor={i % 2 ? '#E4F5D8' : color} stopOpacity="1" />
                    <Stop offset="0.78" stopColor={color} stopOpacity="0.45" />
                    <Stop offset="1" stopColor={color} stopOpacity="0" />
                  </LinearGradient>
                ))}
              </Defs>
              {GLOW_LINES.map((i) => (
                <WaveLine
                  key={`glow${i}`}
                  index={i}
                  stroke={`url(#line${i})`}
                  strokeWidth={10}
                  opacity={0.12}
                  {...{ width, height, phase, amp, smooth }}
                />
              ))}
              {WAVE_COLORS.map((color, i) => (
                <WaveLine
                  key={color + i}
                  index={i}
                  stroke={`url(#line${i})`}
                  strokeWidth={i === Math.floor(WAVE_LINES / 2) ? 2.6 : 1.2 + (i % 3) * 0.5}
                  opacity={0.55 + 0.45 * Math.sin((Math.PI * (i + 1)) / (WAVE_LINES + 1))}
                  {...{ width, height, phase, amp, smooth }}
                />
              ))}
            </Svg>
          </Animated.View>
        </>
      ) : null}
    </View>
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
    d: wavePath(index, WAVE_LINES, width.value, height.value, phase.value, amp.value, smooth.value),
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
