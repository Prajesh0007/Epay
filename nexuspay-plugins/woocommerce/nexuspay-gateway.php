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
        private $api_key, $api_secret;
        
        public function __construct() {
            $this->id = 'nexuspay';
            $this->icon = ''; // URL to an icon
            $this->has_fields = true;
            $this->method_title = 'NexusPay Gateway';
            $this->method_description = 'Hosted test checkout only. Orders stay pending and must never be fulfilled.';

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
                    'default' => 'no'
                ),
                'title' => array(
                    'title'       => 'Title',
                    'type'        => 'text',
                    'description' => 'This controls the title which the user sees during checkout.',
                    'default'     => 'NexusPay (test only)',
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
            echo '<p>Test checkout only. No live payment or shipment.</p>';
        }

        private function request($path, $payload, $key) {
            if (!defined('NEXUSPAY_API') || wp_parse_url(NEXUSPAY_API, PHP_URL_SCHEME) !== 'https'
                || !$this->api_key || !$this->api_secret) {
                throw new Exception('Missing configuration');
            }
            $result = wp_safe_remote_post(rtrim(NEXUSPAY_API, '/') . $path, array(
                'redirection' => 0,
                'timeout' => 15,
                'headers' => array(
                    'Content-Type' => 'application/json',
                    'Authorization' => 'Basic ' . base64_encode($this->api_key . ':' . $this->api_secret),
                    'Idempotency-Key' => $key
                ),
                'body' => wp_json_encode($payload)
            ));
            if (is_wp_error($result) || wp_remote_retrieve_response_code($result) !== 200) {
                throw new Exception('Gateway unavailable');
            }
            $body = json_decode(wp_remote_retrieve_body($result), true);
            if (empty($body['success']) || empty($body['data']['id'])) {
                throw new Exception('Invalid response');
            }
            return $body['data'];
        }

        public function process_payment($order_id) {
            try {
                $order = wc_get_order($order_id);
                if (!$order || !$order->needs_payment()) {
                    throw new Exception('Invalid order');
                }
                $key = hash('sha256', home_url() . ':' . $order->get_order_key());
                $price = array('amount' => (int) round((float) $order->get_total() * 100),
                               'currency' => $order->get_currency());
                $remote = $this->request('/orders', $price, $key . '-order');
                $payment = $this->request('/payments', array_merge($price, array(
                    'order_id' => $remote['id'], 'method' => 'stripe'
                )), $key . '-payment');
                $url = $payment['checkout_url'] ?? '';
                if (strpos($url, 'https://checkout.stripe.com/') !== 0) {
                    throw new Exception('Invalid redirect');
                }
                // Redirect success never authorizes stock changes or fulfillment.
                $order->update_meta_data('_nexus_test_payment', $payment['id']);
                $order->save();
                return array('result' => 'success', 'redirect' => $url);
            } catch (Exception $e) {
                wc_add_notice('Test checkout unavailable.', 'error');
                return array('result' => 'failure');
            }
        }
    }
}

add_filter('woocommerce_payment_gateways', 'add_nexuspay_gateway_class');
function add_nexuspay_gateway_class($methods) {
    $methods[] = 'WC_Gateway_NexusPay';
    return $methods;
}
