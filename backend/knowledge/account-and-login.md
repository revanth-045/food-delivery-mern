# Accounts and signing in

## Creating an account

An account needs a name, a valid email address and a password of **at least 8
characters**. Passwords are hashed before storage and are never readable by the
restaurant or its staff.

An email address can only be registered once. Attempting to register an address that
already exists returns an error rather than creating a second account.

## Signing in

Sign in with the email and password used at registration. A successful sign-in issues
a token that keeps the session active in that browser; signing out discards it.

## Forgotten passwords

Self-service password reset is not currently available — there is no "forgot
password" link on the sign-in form. Contact support from the email address on the
account and a reset will be arranged manually. Support cannot recover an existing
password, only set a new one, because passwords are stored hashed and cannot be
read back by anyone.

## Why an account is required to order

The cart, order history and delivery address are all tied to an account, and the
assistant can only look up orders for a signed-in customer. Browsing the menu does
not require an account; placing an order does.

## Ordering without an account

Guest checkout is not supported. Every order must be placed from a signed-in
account, because the cart, the delivery address and the order history are all
stored against it. Browsing the menu, filtering dishes and viewing prices all work
without signing in — only checkout requires an account.
