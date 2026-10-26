import Foundation
import UIKit

public class NexusPay {
    private let publicKey: String
    private let baseURL = "https://api.nexuspay.com/api/v1"
    
    public init(publicKey: String) {
        self.publicKey = publicKey
    }
    
    /// Presents a secure, PCI-compliant payment sheet over the current View Controller
    public func presentPaymentSheet(over viewController: UIViewController, orderId: String, amount: Int, completion: @escaping (Result<String, Error>) -> Void) {
        // In a full SDK, this would instantiate a native UIViewController with a secure card form
        print("Presenting NexusPay Payment Sheet for Order: \(orderId)")
        
        // Mocking the backend API call that would happen after the user enters card details
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
            let mockPaymentId = "pay_\(UUID().uuidString)"
            completion(.success(mockPaymentId))
        }
    }
    
    /// Tokenizes a card directly if the merchant builds their own PCI-compliant UI
    public func tokenizeCard(cardNumber: String, expMonth: Int, expYear: Int, cvv: String, completion: @escaping (Result<String, Error>) -> Void) {
        // Construct the Basic Auth Header
        let credentials = "\(publicKey):"
        guard let authData = credentials.data(using: .utf8) else { return }
        let base64Auth = authData.base64EncodedString()
        
        var request = URLRequest(url: URL(string: "\(baseURL)/tokens")!)
        request.httpMethod = "POST"
        request.addValue("Basic \(base64Auth)", forHTTPHeaderField: "Authorization")
        request.addValue("application/json", forHTTPHeaderField: "Content-Type")
        
        // Native URLSession call...
    }
}
