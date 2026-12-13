import { redirect } from 'next/navigation';
import { routing } from '@/i18n/routing';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

/** Privremeno: ON međustrana isključena — odmah na shop sa brand=on. */
export default async function OnBrandPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect(`/${locale}/shop?brand=on`);
}
