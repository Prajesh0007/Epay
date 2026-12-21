import UIKit
import SafariServices

/// Launch only. The merchant server must confirm capture via the gateway.
public enum NexusPay {
    @MainActor
    public static func openCheckout(over controller: UIViewController, url: URL) throws {
        guard url.scheme == "https", url.host == "checkout.stripe.com",
              url.user == nil, url.password == nil, url.port == nil else {
            throw URLError(.badURL)
        }
        controller.present(SFSafariViewController(url: url), animated: true)
    }
}
