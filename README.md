# Trackr Webhook Client for Google Tag Manager Server Side

A server container client that receives WooCommerce orders and refunds from the Trackr BD WordPress plugin and runs your container once for each, as a `purchase` or `refund` event.

## Install

1. In your **server** container, open **Templates > Client Templates > New**.
2. Open the menu, choose **Import**, select `template.tpl` and save.
3. Open **Clients > New**, choose **Trackr Webhook Client** and save. Keep the path `/trackr/wp` unless you changed it in the plugin.
4. Publish the container.

## What it does

- Claims `POST` requests on the configured path only.
- Turns `purchase`, `order_paid` and `order_completed` into `purchase`. `refund` stays `refund`. The original name is kept in `trackr_wp_event`.
- Passes on the event ID, order details, items, customer details, and the Meta `_fbp` and `_fbc` cookies as event data.
- Answers `200` once the container has run, or `400` if the body isn't valid JSON or has no event name.

If more than one of these order events is sent for the same order, your tags receive a `purchase` for each. Use `event_id` or `transaction_id` to deduplicate.

The endpoint doesn't check who sent a request, so don't treat its events as proof of payment.

## Test

```sh
node test/harness.mjs
```

## Licence

Apache-2.0. See [LICENSE](LICENSE).
