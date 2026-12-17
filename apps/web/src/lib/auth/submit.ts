import type { LoginData, SignupData } from './schemas';

// Stubs until the auth client exists (T-4.1). They must never log `data`: it holds a password.

export async function submitSignup(_data: SignupData): Promise<void> {}

export async function submitLogin(_data: LoginData): Promise<void> {}
