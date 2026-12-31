/**
 * What a customer has finished during signup. The agent can read all of it, so it
 * never says why the customer is stuck (spec section 5, invariant 8).
 */
export interface SetupState {
  profileComplete: boolean;
  paymentMethodAdded: boolean;
  videoUploaded: boolean;
}
