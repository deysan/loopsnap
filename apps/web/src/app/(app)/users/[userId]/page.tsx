import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { ProfileNavigation } from '@/components/users/profile-navigation';
import { UserProfile } from '@/components/users/user-profile';
import { LOGIN_PATH } from '@/lib/auth/routes';
import { getSessionUser } from '@/lib/auth/session';

export const metadata: Metadata = { title: 'Profile' };

// Not the generated `PageProps`: it lives in `.next/types`, so lint would fail without a build.
// The key must match the folder name `[userId]`; the type check does not compare the two.
type UserPageProps = { params: Promise<{ userId: string }> };

/** The profile of the user in the address. Everything on it is loaded in the browser. */
export default async function UserPage({ params }: UserPageProps) {
  // The proxy only saw a cookie; here the backend validates it.
  const viewer = await getSessionUser();
  if (!viewer) redirect(LOGIN_PATH);

  const { userId } = await params;
  return (
    <>
      <ProfileNavigation />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <UserProfile userId={userId} viewerId={viewer.id} />
      </main>
    </>
  );
}
