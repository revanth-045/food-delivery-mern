# Cart and placing an order

## How the cart works

Items are added from the menu and quantities adjusted from the cart page. A signed-in
customer's cart is stored against their account, so it survives closing the browser
and reappears on the next sign-in.

Adding an item while signed out keeps it in the browser only, and it will not follow
the customer to another device.

## Placing an order

From the cart, proceed to checkout, enter a delivery address, and complete payment
through Stripe. The order is created once payment succeeds, and the cart is emptied
at that point.

## Changing an order after it is placed

Orders cannot be edited once placed. There is no way to add an item, remove an item,
or change a quantity after payment. The only options are cancelling the whole order
while it is still in Food Processing, or placing a second order.

## Minimum and maximum order size

There is no minimum order value. There is no hard maximum, but very large orders may
take longer than the standard delivery estimate.
