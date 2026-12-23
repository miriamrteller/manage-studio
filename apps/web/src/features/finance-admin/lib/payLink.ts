/** A payment request's secure pay link: opens the client's own payment, no sign-in needed. */
export function payLinkFor(token: string, origin = window.location.origin): string {
  return `${origin}/pay/${token}`;
}
