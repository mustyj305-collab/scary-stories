import Link from 'next/link';
export default function Forbidden() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="card card-pad max-w-md text-center">
        <h1 className="text-lg font-semibold text-navy dark:text-white">Access restricted</h1>
        <p className="mt-2 text-sm text-slate-500">You do not have permission to view this page. Contact your administrator if you need access.</p>
        <Link href="/dashboard" className="btn-primary mt-4">Back to dashboard</Link>
      </div>
    </main>
  );
}
