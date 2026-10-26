class NexusPayCheckout {
  constructor(publicKey, options = {}) {
    this.publicKey = publicKey;
    this.baseUrl = options.baseUrl || 'http://localhost:8001/api/v1';
    this.elements = {};
    this.selectedMethod = 'card';
    this.selectedUpiApp = null;
  }

  /**
   * Mounts the credit card and UPI forms inside the specified container
   */
  mount(containerId) {
    const container = document.getElementById(containerId);
    if (!container) throw new Error(`Container #${containerId} not found`);

    container.innerHTML = `
      <style>
        .np-form { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .np-tabs { display: flex; border-bottom: 1px solid #E5E7EB; margin-bottom: 20px; }
        .np-tab { flex: 1; padding: 10px 0; text-align: center; cursor: pointer; font-weight: 500; font-size: 14px; color: #6B7280; border-bottom: 2px solid transparent; transition: all 0.2s; }
        .np-tab.active { color: #2563EB; border-bottom-color: #2563EB; }
        .np-tab:hover:not(.active) { color: #374151; }
        .np-tab-content { display: none; }
        .np-tab-content.active { display: block; animation: np-fade 0.3s; }
        @keyframes np-fade { from { opacity: 0; } to { opacity: 1; } }
        .np-row { display: flex; gap: 10px; margin-bottom: 15px; }
        .np-field { flex: 1; display: flex; flex-direction: column; gap: 5px; }
        .np-label { font-size: 14px; font-weight: 500; color: #374151; }
        .np-input { padding: 10px 12px; border: 1px solid #D1D5DB; border-radius: 6px; font-size: 16px; transition: border-color 0.2s; box-sizing: border-box; width: 100%; }
        .np-input:focus { outline: none; border-color: #2563EB; box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .np-error { color: #DC2626; font-size: 13px; margin-top: 10px; display: none; text-align: center; }
        
        .np-upi-apps { display: flex; gap: 10px; margin-bottom: 15px; }
        .np-upi-app { flex: 1; border: 1px solid #D1D5DB; border-radius: 8px; padding: 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s; gap: 8px; background: #fff; }
        .np-upi-app:hover { border-color: #9CA3AF; background: #F9FAFB; }
        .np-upi-app.active { border-color: #2563EB; background: #EFF6FF; box-shadow: 0 0 0 1px #2563EB; }
        .np-upi-icon { width: 32px; height: 32px; object-fit: contain; }
        .np-upi-name { font-size: 12px; font-weight: 500; color: #4B5563; }
        .np-divider { display: flex; align-items: center; text-align: center; margin: 15px 0; color: #9CA3AF; font-size: 12px; text-transform: uppercase; }
        .np-divider::before, .np-divider::after { content: ''; flex: 1; border-bottom: 1px solid #E5E7EB; }
        .np-divider:not(:empty)::before { margin-right: .25em; }
        .np-divider:not(:empty)::after { margin-left: .25em; }
      </style>
      <div class="np-form">
        <!-- Tabs -->
        <div class="np-tabs">
          <div class="np-tab active" id="np-tab-card">Credit / Debit Card</div>
          <div class="np-tab" id="np-tab-upi">UPI Apps</div>
        </div>

        <!-- Card Form -->
        <div class="np-tab-content active" id="np-content-card">
          <div class="np-field" style="margin-bottom: 15px;">
            <label class="np-label">Card Number</label>
            <input type="text" id="np-card" class="np-input" placeholder="0000 0000 0000 0000" maxlength="19" autocomplete="cc-number">
          </div>
          <div class="np-row">
            <div class="np-field">
              <label class="np-label">Expiry (MM/YY)</label>
              <input type="text" id="np-exp" class="np-input" placeholder="MM/YY" maxlength="5" autocomplete="cc-exp">
            </div>
            <div class="np-field">
              <label class="np-label">CVC</label>
              <input type="password" id="np-cvc" class="np-input" placeholder="123" maxlength="4" autocomplete="cc-csc">
            </div>
          </div>
        </div>

        <!-- UPI Form -->
        <div class="np-tab-content" id="np-content-upi">
          <div class="np-upi-apps">
            <div class="np-upi-app" id="np-app-gpay" data-vpa="user@okaxis">
              <img class="np-upi-icon" src="https://upload.wikimedia.org/wikipedia/commons/f/f2/Google_Pay_Logo.svg" alt="GPay">
              <span class="np-upi-name">GPay</span>
            </div>
            <div class="np-upi-app" id="np-app-phonepe" data-vpa="user@ybl">
              <img class="np-upi-icon" src="https://download.logo.wine/logo/PhonePe/PhonePe-Logo.wine.png" style="width: 40px;" alt="PhonePe">
              <span class="np-upi-name">PhonePe</span>
            </div>
            <div class="np-upi-app" id="np-app-paytm" data-vpa="user@paytm">
              <img class="np-upi-icon" src="https://upload.wikimedia.org/wikipedia/commons/2/24/Paytm_Logo_%28standalone%29.svg" style="width: 40px;" alt="Paytm">
              <span class="np-upi-name">Paytm</span>
            </div>
          </div>
          
          <div class="np-divider">OR</div>

          <div class="np-field">
            <label class="np-label">Enter any UPI ID</label>
            <input type="text" id="np-vpa" class="np-input" placeholder="username@upi" autocomplete="off">
          </div>
        </div>

        <div id="np-error" class="np-error"></div>
      </div>
    `;

    this.elements = {
      cardTab: document.getElementById('np-tab-card'),
      upiTab: document.getElementById('np-tab-upi'),
      cardContent: document.getElementById('np-content-card'),
      upiContent: document.getElementById('np-content-upi'),
      card: document.getElementById('np-card'),
      exp: document.getElementById('np-exp'),
      cvc: document.getElementById('np-cvc'),
      vpa: document.getElementById('np-vpa'),
      error: document.getElementById('np-error'),
      apps: [
        document.getElementById('np-app-gpay'),
        document.getElementById('np-app-phonepe'),
        document.getElementById('np-app-paytm')
      ]
    };

    // Tab Switching Logic
    this.elements.cardTab.addEventListener('click', () => this.switchTab('card'));
    this.elements.upiTab.addEventListener('click', () => this.switchTab('upi'));

    // UPI App Selection Logic
    this.elements.apps.forEach(app => {
      app.addEventListener('click', () => {
        // Remove active class from all
        this.elements.apps.forEach(a => a.classList.remove('active'));
        // Add active to selected
        app.classList.add('active');
        // Auto-fill the VPA input
        this.elements.vpa.value = app.getAttribute('data-vpa');
        this.selectedUpiApp = app.id;
      });
    });

    // If user types manually, deselect apps
    this.elements.vpa.addEventListener('input', () => {
      this.elements.apps.forEach(a => a.classList.remove('active'));
      this.selectedUpiApp = null;
    });
  }

  switchTab(method) {
    this.selectedMethod = method;
    this.elements.error.style.display = 'none';
    
    if (method === 'card') {
      this.elements.cardTab.classList.add('active');
      this.elements.upiTab.classList.remove('active');
      this.elements.cardContent.classList.add('active');
      this.elements.upiContent.classList.remove('active');
    } else {
      this.elements.upiTab.classList.add('active');
      this.elements.cardTab.classList.remove('active');
      this.elements.upiContent.classList.add('active');
      this.elements.cardContent.classList.remove('active');
    }
  }

  /**
   * Processes the payment by directly contacting the NexusPay API
   */
  async processPayment(orderId, amount) {
    try {
      this.elements.error.style.display = 'none';

      let methodData = {};

      if (this.selectedMethod === 'card') {
        const cardNumber = this.elements.card.value.replace(/\s/g, '');
        const [expMonth, expYear] = this.elements.exp.value.split('/');
        const cvc = this.elements.cvc.value;

        if (!cardNumber || !expMonth || !expYear || !cvc) {
          throw new Error("Please fill in all card details.");
        }

        methodData = {
          number: cardNumber,
          expiry_month: parseInt(expMonth, 10),
          expiry_year: parseInt(`20${expYear}`, 10),
          cvv: cvc
        };
      } else if (this.selectedMethod === 'upi') {
        const vpa = this.elements.vpa.value.trim();
        if (!vpa || !vpa.includes('@')) {
          throw new Error("Please select a UPI App or enter a valid UPI ID (e.g. user@okaxis).");
        }
        methodData = { vpa };
      }

      // Basic auth using the public key (secret left blank)
      const credentials = btoa(`${this.publicKey}:`);

      const response = await fetch(`${this.baseUrl}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${credentials}`
        },
        body: JSON.stringify({
          order_id: orderId,
          amount: amount || 0, // Fallback to 0 if not provided
          method: this.selectedMethod,
          method_data: methodData
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error?.description || 'Payment failed');
      }

      if (data.data && data.data.status === 'FAILED') {
        throw new Error(data.data.error_description || 'Transaction declined by bank.');
      }

      return { success: true, payment: data.data };
    } catch (err) {
      this.elements.error.innerText = err.message;
      this.elements.error.style.display = 'block';
      return { success: false, error: err.message };
    }
  }
}

window.NexusPayCheckout = NexusPayCheckout;
