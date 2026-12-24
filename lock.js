// Face ID tramite WebAuthn. Serve a coprire il saldo sullo schermo: non cifra l'archivio.
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const toB64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
// Bit "utente verificato" nei dati restituiti dal dispositivo.
const verified = auth => !!(new Uint8Array(auth)[32] & 4);

export async function available() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { return false; }
}
export async function register() {
  const c = await navigator.credentials.create({ publicKey: {
    challenge: rnd(32), rp: { name: 'Conti miei' },
    user: { id: rnd(16), name: 'Conti miei', displayName: 'Conti miei' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    attestation: 'none', timeout: 60000 } });
  if (!c || !verified(c.response.getAuthenticatorData())) throw new Error('non verificato');
  return toB64(c.rawId);
}
export async function verify(credId) {
  const c = await navigator.credentials.get({ publicKey: {
    challenge: rnd(32), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: fromB64(credId), transports: ['internal'] }] } });
  return !!c && toB64(c.rawId) === credId && verified(c.response.authenticatorData);
}
