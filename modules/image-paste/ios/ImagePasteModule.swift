import ExpoModulesCore
import ObjectiveC
import UIKit

/// Incolla le foto copiate nel campo della chat come fa ChatGPT: tenendo premuto sul campo, nel
/// menu di sistema compare "Incolla" anche quando negli appunti c'è solo un'immagine, e l'immagine
/// diventa un allegato (il testo si incolla come sempre).
///
/// Il campo multilinea di React Native è un `RCTUITextView`: ne sostituiamo `canPerformAction` e
/// `paste:` (solo per il campo attivato da JS con `setEnabled(true)`). Leggere gli appunti dopo il
/// tocco su "Incolla" del menu non fa comparire l'avviso di iOS.
public final class ImagePasteModule: Module {
  fileprivate static weak var current: ImagePasteModule?
  fileprivate static var enabled = false

  public func definition() -> ModuleDefinition {
    Name("ImagePaste")

    Events("onPasteImage")

    OnCreate {
      ImagePasteModule.current = self
      DispatchQueue.main.async { TextViewPatch.install() }
    }

    Function("setEnabled") { (on: Bool) in
      ImagePasteModule.enabled = on
    }
  }

  /// Il campo `view` è quello della chat e negli appunti c'è una foto?
  fileprivate static func wantsImage(_ view: AnyObject) -> Bool {
    guard enabled, current != nil, let view = view as? UIView, view.isFirstResponder else {
      return false
    }
    return UIPasteboard.general.hasImages
  }

  /// Salva le foto degli appunti come JPEG temporanei e le manda a JS. `false` se non c'erano.
  fileprivate func pasteImages() -> Bool {
    let images = UIPasteboard.general.images ?? []
    var files: [[String: String]] = []
    for image in images.prefix(5) {
      guard let data = image.jpegData(compressionQuality: 0.85) else { continue }
      let url = FileManager.default.temporaryDirectory
        .appendingPathComponent("incollata-\(UUID().uuidString).jpg")
      do {
        try data.write(to: url)
        files.append(["uri": url.absoluteString, "mimeType": "image/jpeg"])
      } catch {
        continue
      }
    }
    if files.isEmpty { return false }
    sendEvent("onPasteImage", ["files": files])
    return true
  }
}

private enum TextViewPatch {
  private static var installed = false

  static func install() {
    guard !installed, let cls = NSClassFromString("RCTUITextView") else { return }
    installed = true

    let canSel = #selector(UIResponder.canPerformAction(_:withSender:))
    let pasteSel = #selector(UIResponderStandardEditActions.paste(_:))

    if let method = class_getInstanceMethod(cls, canSel) {
      typealias CanFn = @convention(c) (AnyObject, Selector, Selector, AnyObject?) -> Bool
      let original = unsafeBitCast(method_getImplementation(method), to: CanFn.self)
      let block: @convention(block) (AnyObject, Selector, AnyObject?) -> Bool = {
        view, action, sender in
        if action == pasteSel, ImagePasteModule.wantsImage(view) { return true }
        return original(view, canSel, action, sender)
      }
      method_setImplementation(method, imp_implementationWithBlock(block))
    }

    if let method = class_getInstanceMethod(cls, pasteSel) {
      typealias PasteFn = @convention(c) (AnyObject, Selector, AnyObject?) -> Void
      let original = unsafeBitCast(method_getImplementation(method), to: PasteFn.self)
      let block: @convention(block) (AnyObject, AnyObject?) -> Void = { view, sender in
        if ImagePasteModule.wantsImage(view), ImagePasteModule.current?.pasteImages() == true {
          return
        }
        original(view, pasteSel, sender)
      }
      method_setImplementation(method, imp_implementationWithBlock(block))
    }
  }
}
