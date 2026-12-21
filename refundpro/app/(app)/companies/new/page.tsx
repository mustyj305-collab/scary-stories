import { requireSession } from '@/lib/auth';
import { PageHeader, Card } from '@/components/ui';
import { ActionForm } from '@/components/client-ui';
import { CompanyFields } from '@/components/forms/company-form';
import { staffOptions, facilitatorOptions } from '@/lib/lookups';
import { createCompany } from '../actions';

export const metadata = { title: 'Add company' };

export default async function NewCompanyPage() {
  await requireSession({ perm: 'create' });
  const [officers, facilitators] = await Promise.all([staffOptions(), facilitatorOptions()]);
  return (
    <div>
      <PageHeader title="Add New Company" back={{ href: '/companies', label: 'Companies' }}
        description="A unique reference (COMP-YYYY-NNNN) and the 17 standard document folders are created automatically." />
      <Card><ActionForm action={createCompany}><CompanyFields officers={officers} facilitators={facilitators} isNew /></ActionForm></Card>
    </div>
  );
}
