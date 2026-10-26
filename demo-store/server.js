const express = require('express');
const cors = require('cors');
const path = require('path');
// Import the compiled SDK
const { default: NexusPay } = require('nexuspay-sdk');

const app = express();
app.use(cors());
app.use(express.json());

// Serve the static frontend
app.use(express.static(path.join(__dirname, 'public')));

// Initialize NexusPay Client with Merchant API Keys
const nexuspay = new NexusPay({
  keyId: process.env.NEXUSPAY_API_KEY || 'pk_test_e44cc6e6ae0a5a67979172229ecaf39c',
  keySecret: process.env.NEXUSPAY_API_SECRET || 'sk_test_bf96f8d19da481dbfbee906f0631a5272d47e341bb22efc0652ed1b471cc9303',
  baseUrl: 'http://localhost:8001/api/v1'
});

// Endpoint for frontend to get the public key safely
app.get('/api-key', (req, res) => {
  res.json({ publicKey: 'pk_test_e44cc6e6ae0a5a67979172229ecaf39c' });
});

// Endpoint: Called by frontend when user clicks "Checkout" to create an Order
app.post('/create-order', async (req, res) => {
  try {
    const { items } = req.body;
    
    // In a real app, you would calculate total from database
    const amount = 12900; // $129.00 for Acme Sneakers

    console.log(`[Acme Backend] Creating order for $${amount/100}...`);

    const order = await nexuspay.orders.create({
      amount: amount,
      currency: 'USD',
      notes: { item: 'Acme Pro Sneakers', sku: 'SNEAK-123' }
    });

    console.log(`[Acme Backend] Order created successfully: ${order.id}`);
    
    res.json({ orderId: order.id, amount: order.amount });
  } catch (err) {
    console.error('[Acme Backend] Error creating order:', err.message || err);
    res.status(500).json({ error: 'Failed to create order' });
  }
});

const PORT = 4001;
app.listen(PORT, () => {
  console.log(`[Acme Store] Server running on http://localhost:${PORT}`);
});
