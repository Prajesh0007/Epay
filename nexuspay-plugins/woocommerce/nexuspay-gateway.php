<?php
/**
 * Plugin Name: NexusPay WooCommerce Gateway
 * Description: Extends WooCommerce by adding the NexusPay Gateway.
 * Version: 1.0.0
 * Author: NexusPay
 */

if (!defined('ABSPATH')) {
    exit; // Exit if accessed directly
}

// Make sure WooCommerce is active
if (!in_array('woocommerce/woocommerce.php', apply_filters('active_plugins', get_option('active_plugins')))) {
    return;
}

add_action('plugins_loaded', 'init_nexuspay_gateway_class');

function init_nexuspay_gateway_class() {
    class WC_Gateway_NexusPay extends WC_Payment_Gateway {
        
        public function __construct() {
            $this->id = 'nexuspay';
            $this->icon = ''; // URL to an icon
            $this->has_fields = true;
            $this->method_title = 'NexusPay Gateway';
            $this->method_description = 'Allows payments securely via NexusPay.';

            $this->init_form_fields();
            $this->init_settings();

            $this->title = $this->get_option('title');
            $this->api_key = $this->get_option('api_key');
            $this->api_secret = $this->get_option('api_secret');

            add_action('woocommerce_update_options_payment_gateways_' . $this->id, array($this, 'process_admin_options'));
        }

        public function init_form_fields() {
            $this->form_fields = array(
                'enabled' => array(
                    'title'   => 'Enable/Disable',
                    'type'    => 'checkbox',
                    'label'   => 'Enable NexusPay Payment',
                    'default' => 'yes'
                ),
                'title' => array(
                    'title'       => 'Title',
                    'type'        => 'text',
                    'description' => 'This controls the title which the user sees during checkout.',
                    'default'     => 'Credit Card (NexusPay)',
                ),
                'api_key' => array(
                    'title' => 'API Key',
                    'type'  => 'text',
                ),
                'api_secret' => array(
                    'title' => 'API Secret',
                    'type'  => 'password',
                )
            );
        }

        public function payment_fields() {
            // Here we would enqueue the NexusPay checkout.js script!
            echo '<div id="nexuspay-card-element"></div>';
            echo '<script src="https://api.nexuspay.com/static/checkout.js"></script>';
            echo '<script>
                    const nexuspay = new NexusPayCheckout("' . esc_js($this->api_key) . '");
                    nexuspay.mount("nexuspay-card-element");
                  </script>';
        }

        public function process_payment($order_id) {
            $order = wc_get_order($order_id);
            
            // In a real plugin, we would validate the payment token from checkout.js
            // and call the NexusPay API here using wp_remote_post() to capture funds.
            
            $order->payment_complete();
            $order->reduce_order_stock();
            
            WC()->cart->empty_cart();
            
            return array(
                'result'   => 'success',
                'redirect' => $this->get_return_url($order)
            );
        }
    }
}

add_filter('woocommerce_payment_gateways', 'add_nexuspay_gateway_class');
function add_nexuspay_gateway_class($methods) {
    $methods[] = 'WC_Gateway_NexusPay';
    return $methods;
}
