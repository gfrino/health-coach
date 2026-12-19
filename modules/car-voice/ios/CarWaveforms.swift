import CoreGraphics
import Foundation
import UIKit

/// Onde animate per il template vocale di CarPlay: solo righe orizzontali nei colori dell'alba
/// (crema, oro, pesca, rosa, menta) su fondo trasparente, che restano sul nero di CarPlay. Sono le
/// stesse righe della modalità vocale del telefono (src/voice/waves.ts), senza il paesaggio.
///
/// CarPlay non permette alle app vocali di disegnare liberamente sullo schermo dell'auto né di
/// seguire il volume in tempo reale: ogni stato del template ha una sola immagine, che però può
/// essere animata. Qui si generano i fotogrammi (solo CoreGraphics, si vedono anche su Mac):
/// - speaking: righe che si gonfiano a sillabe irregolari, come il parlato;
/// - listening: onda morbida che scorre, più bassa;
/// - thinking: righe che respirano piano, raccolte;
/// - connecting: una luce che attraversa righe quasi ferme;
/// - idle: righe piatte e spente (in pausa).
enum CarWaveformKind: String, CaseIterable {
  case idle, connecting, listening, thinking, speaking
}

struct CarWaveforms {
  /// 260×120 pt a 2x: abbastanza larghe da sembrare un orizzonte, leggere in memoria.
  static let size = CGSize(width: 260, height: 120)
  static let scale: CGFloat = 2

  /// Colori (RGB) della luce del mattino: oro, rosa, crema, pesca, menta.
  static let palette: [[CGFloat]] = [
    [1.00, 0.89, 0.63],
    [0.94, 0.67, 0.71],
    [1.00, 0.98, 0.90],
    [1.00, 0.78, 0.63],
    [0.78, 0.94, 0.84],
  ]
  /// Oro dell'alba, per le icone della schermata iniziale.
  static let accentColor = UIColor(red: 0.96, green: 0.77, blue: 0.56, alpha: 1)

  /// Numero di fotogrammi e durata del ciclo per ogni stato.
  static func timing(_ kind: CarWaveformKind) -> (frames: Int, duration: Double) {
    switch kind {
    case .idle: return (1, 1)
    case .connecting: return (16, 1.4)
    case .listening: return (28, 2.2)
    case .thinking: return (20, 2.0)
    case .speaking: return (36, 2.4)
    }
  }

  static func frames(_ kind: CarWaveformKind) -> [CGImage] {
    let (count, _) = timing(kind)
    return (0..<count).compactMap { frame(kind, t: Double($0) / Double(count)) }
  }

  /// Un fotogramma, con `t` da 0 a 1 lungo il ciclo (l'ultimo si ricollega al primo: le fasi
  /// usano solo multipli interi di 2π).
  static func frame(_ kind: CarWaveformKind, t: Double) -> CGImage? {
    let w = Int(size.width * scale)
    let h = Int(size.height * scale)
    guard
      let ctx = CGContext(
        data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return nil }
    ctx.scaleBy(x: scale, y: scale)
    let count = palette.count
    // Prima gli aloni (larghi e tenui) delle righe centrali, poi le righe.
    for i in [1, 2, 3] {
      drawLine(ctx, kind: kind, t: t, index: i, count: count, width: 9, alpha: 0.13)
    }
    for i in 0..<count {
      let center = abs(Double(i) - Double(count - 1) / 2) < 0.6
      let alpha = 0.55 + 0.45 * sin(Double.pi * Double(i + 1) / Double(count + 1))
      drawLine(ctx, kind: kind, t: t, index: i, count: count, width: center ? 2.6 : 1.6, alpha: alpha)
    }
    return ctx.makeImage()
  }

  // MARK: - Righe

  /// Ampiezza 0…1 di una riga nel punto `u` (0…1 da sinistra a destra) per lo stato e il tempo.
  static func amplitude(_ kind: CarWaveformKind, t: Double, u: Double) -> Double {
    switch kind {
    case .idle: return 0.03
    case .connecting:
      // Una luce che attraversa righe quasi ferme.
      let d = abs(u - t)
      let glow = max(0, 1 - min(d, 1 - d) * 4)
      return 0.05 + 0.18 * glow
    case .listening: return 0.16 + 0.1 * (0.5 + 0.5 * sin(2 * .pi * t))
    case .thinking: return 0.1 + 0.05 * (0.5 + 0.5 * cos(2 * .pi * t))
    case .speaking: return 0.12 + 0.75 * speech(t: t, pos: u)
    }
  }

  private static func drawLine(
    _ ctx: CGContext, kind: CarWaveformKind, t: Double, index: Int, count: Int,
    width: CGFloat, alpha: Double
  ) {
    let w = Double(size.width)
    let h = Double(size.height)
    let cy = h / 2
    let spread = h * (kind == .speaking ? 0.075 : kind == .idle ? 0.04 : 0.055)
    let offset = (Double(index) - Double(count - 1) / 2) * spread
    let maxA = h * 0.42
    // Frequenze diverse per riga; fasi con multipli interi del ciclo, così l'animazione si chiude.
    let f1 = 1.2 + Double(index % 3) * 0.4
    let f2 = 2.6 + Double(index % 4) * 0.5
    let p1 = Double(index) * 0.9
    let p2 = Double(index) * 1.7
    let dir: Double = index % 2 == 0 ? 1 : -1
    let path = CGMutablePath()
    let steps = 60
    for s in 0...steps {
      let u = Double(s) / Double(steps)
      let env = pow(sin(Double.pi * u), 1.6)
      let wave =
        sin(2 * .pi * (f1 * u + dir * t) + p1) * 0.65
        + sin(2 * .pi * (f2 * u - 2 * t) + p2) * 0.35
      let a = amplitude(kind, t: t, u: u)
      let y = cy + offset * (0.4 + 0.6 * env) + wave * maxA * a * env
      let point = CGPoint(x: u * w, y: y)
      if s == 0 { path.move(to: point) } else { path.addLine(to: point) }
    }

    // Tratto colorato con sfumatura orizzontale: trasparente ai bordi, pieno e chiaro al centro.
    let rgb = palette[index % palette.count]
    let dimmed = kind == .idle ? 0.45 : 1.0
    let a = CGFloat(alpha * dimmed)
    let light: [CGFloat] = index % 2 == 1 ? [1.0, 0.98, 0.92] : [rgb[0], rgb[1], rgb[2]]
    let colors = [
      CGColor(red: rgb[0], green: rgb[1], blue: rgb[2], alpha: 0),
      CGColor(red: rgb[0], green: rgb[1], blue: rgb[2], alpha: a * 0.5),
      CGColor(red: light[0], green: light[1], blue: light[2], alpha: a),
      CGColor(red: rgb[0], green: rgb[1], blue: rgb[2], alpha: a * 0.5),
      CGColor(red: rgb[0], green: rgb[1], blue: rgb[2], alpha: 0),
    ]
    guard
      let gradient = CGGradient(
        colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray,
        locations: [0, 0.22, 0.5, 0.78, 1])
    else { return }
    ctx.saveGState()
    ctx.addPath(path)
    ctx.setLineWidth(width)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.replacePathWithStrokedPath()
    ctx.clip()
    ctx.drawLinearGradient(
      gradient, start: CGPoint(x: 0, y: cy), end: CGPoint(x: w, y: cy), options: [])
    ctx.restoreGState()
  }

  /// Intensità del parlato: sillabe (impulsi) a intervalli irregolari ma ripetibili, con una
  /// pausa breve nel ciclo; ogni punto riceve l'impulso con un piccolo ritardo e una sua grana.
  static func speech(t: Double, pos: Double) -> Double {
    let syllables: [(at: Double, strength: Double)] = [
      (0.00, 0.85), (0.09, 0.6), (0.16, 1.0), (0.27, 0.7), (0.35, 0.9),
      (0.47, 0.45), (0.62, 0.95), (0.71, 0.65), (0.79, 0.8), (0.88, 0.55),
    ]
    let local = t - (pos - 0.5) * 0.06
    var env = 0.0
    for s in syllables {
      var d = local - s.at
      d -= floor(d)  // ciclo continuo
      let value = d < 0.025 ? d / 0.025 : exp(-(d - 0.025) * 18)
      env = max(env, s.strength * value)
    }
    let grain =
      0.8 + 0.2 * sin(2 * .pi * (t * 3 + pos * 4.3)) * sin(2 * .pi * (t * 5 + pos * 2.1))
    return max(0, min(1, env * grain))
  }

  // MARK: - Icona "Parla con…"

  /// Piccola alba in un cerchio (cielo prugna → pesca, sole sfumato, collina) con tre righe
  /// ondulate chiare: l'icona della riga principale.
  static func talkIcon() -> UIImage {
    let side: CGFloat = 44
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image {
      context in
      let ctx = context.cgContext
      let rect = CGRect(x: 0, y: 0, width: side, height: side)
      ctx.addEllipse(in: rect)
      ctx.clip()
      let space = CGColorSpaceCreateDeviceRGB()
      let sky = [
        CGColor(red: 0.29, green: 0.21, blue: 0.34, alpha: 1),
        CGColor(red: 0.79, green: 0.51, blue: 0.60, alpha: 1),
        CGColor(red: 0.96, green: 0.77, blue: 0.56, alpha: 1),
      ]
      if let g = CGGradient(colorsSpace: space, colors: sky as CFArray, locations: [0, 0.55, 1]) {
        ctx.drawLinearGradient(
          g, start: CGPoint(x: 0, y: 0), end: CGPoint(x: 0, y: side), options: [])
      }
      let sun = [
        CGColor(red: 1, green: 0.97, blue: 0.86, alpha: 1),
        CGColor(red: 1, green: 0.84, blue: 0.59, alpha: 0.9),
        CGColor(red: 1, green: 0.75, blue: 0.47, alpha: 0),
      ]
      if let g = CGGradient(colorsSpace: space, colors: sun as CFArray, locations: [0, 0.6, 1]) {
        let c = CGPoint(x: side / 2, y: side * 0.62)
        ctx.drawRadialGradient(g, startCenter: c, startRadius: 0, endCenter: c, endRadius: 14, options: [])
      }
      let hill = CGMutablePath()
      hill.move(to: CGPoint(x: 0, y: side))
      hill.addLine(to: CGPoint(x: 0, y: side * 0.77))
      hill.addQuadCurve(to: CGPoint(x: side * 0.6, y: side * 0.77), control: CGPoint(x: side * 0.3, y: side * 0.66))
      hill.addQuadCurve(to: CGPoint(x: side, y: side * 0.75), control: CGPoint(x: side * 0.82, y: side * 0.84))
      hill.addLine(to: CGPoint(x: side, y: side))
      hill.closeSubpath()
      ctx.addPath(hill)
      ctx.setFillColor(CGColor(red: 0.48, green: 0.29, blue: 0.33, alpha: 1))
      ctx.fillPath()
      let lines: [(dy: CGFloat, amp: CGFloat, alpha: CGFloat, width: CGFloat)] = [
        (-5, 2.5, 0.8, 1.3), (0, 4, 1, 1.8), (5, 2.5, 0.8, 1.3),
      ]
      for (i, line) in lines.enumerated() {
        let path = CGMutablePath()
        for s in 0...24 {
          let u = CGFloat(s) / 24
          let x = 8 + u * (side - 16)
          let env = sin(.pi * u)
          let y = side * 0.42 + line.dy + sin(2 * .pi * u * 1.5 + CGFloat(i)) * line.amp * env
          if s == 0 { path.move(to: CGPoint(x: x, y: y)) } else { path.addLine(to: CGPoint(x: x, y: y)) }
        }
        ctx.addPath(path)
        ctx.setStrokeColor(UIColor(red: 1, green: 0.98, blue: 0.91, alpha: line.alpha).cgColor)
        ctx.setLineWidth(line.width)
        ctx.setLineCap(.round)
        ctx.strokePath()
      }
    }
  }
}
