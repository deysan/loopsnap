import type { LoginData, SignupData } from './schemas';

// Stubs until the auth client exists (T-4.1): the types fix the contract, the bodies do nothing yet.
// They must never log the data: it holds a password.

export const submitSignup: (data: SignupData) => Promise<void> = async () => {};

export const submitLogin: (data: LoginData) => Promise<void> = async () => {};
