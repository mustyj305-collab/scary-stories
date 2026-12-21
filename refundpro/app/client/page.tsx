import { ClientPortal } from '@/components/client-portal';

export const metadata = { title: 'My refunds' };

export default async function ClientHome({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">My refund applications</h1>
      <ClientPortal selected={sp.app} />
    </div>
  );
}
