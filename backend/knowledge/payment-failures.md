# Payment problems

## The payment failed but money left the account

This is almost always a **pending authorisation**, not a completed charge. When a
Stripe checkout does not complete, the card issuer may still show a temporary hold
for the order amount. The hold is released automatically, typically within 3 to 5
business days, without any action from the customer or the restaurant.

If the amount is still showing after 7 business days, contact support with the
order ID and the date, and it will be traced through Stripe.

## The checkout page did not complete

If the Stripe checkout window was closed, timed out, or the card was declined, the
order is **not** placed and the cart is preserved. Nothing is charged. Start the
checkout again from the cart.

Orders whose payment did not complete are removed automatically and will not appear
in My Orders.

## Being charged twice

Duplicate charges usually mean checkout was submitted twice — for example by
refreshing the payment page. Only one order will exist in My Orders. Report the
duplicate with the order ID and the second charge is refunded in full.

## Declined cards

A decline comes from the card issuer, not from the restaurant, and the reason is not
shared with the merchant. Common causes are insufficient funds, an expired card, or
an international-transaction block. The issuer's support line is the only place that
can say which applies.
