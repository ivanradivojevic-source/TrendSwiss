import { getTranslations, setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import Image from 'next/image';
import { routing } from '@/i18n/routing';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const NOVA_COLORS = [
  { src: '/brands/on/nova-braun.jpg', key: 'colorBrown' },
  { src: '/brands/on/nova-bordeaux.jpg', key: 'colorBordeaux' },
  { src: '/brands/on/nova-dunkelblau.jpg', key: 'colorNavy' },
  { src: '/brands/on/nova-pink.jpg', key: 'colorPink' },
  { src: '/brands/on/nova-schwarz.jpg', key: 'colorBlack' },
  { src: '/brands/on/nova-anthrazit.jpg', key: 'colorAnthracite' },
] as const;

export default async function OnBrandPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('onBrand');

  const btnPrimary =
    'inline-flex min-h-12 items-center justify-center rounded-xl bg-red-600 px-6 py-3 text-base font-semibold text-white shadow-md transition hover:bg-red-700';
  const btnSecondary =
    'inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-6 py-3 text-base font-semibold text-neutral-900 shadow-md ring-1 ring-neutral-300 transition hover:bg-neutral-50';

  const groups = [
    {
      id: 'kids',
      image: '/brands/on/kids.jpg',
      title: t('kids'),
      sizes: t('kidsSizes'),
      models: t('kidsModels'),
    },
    {
      id: 'women',
      image: '/brands/on/women.jpg',
      title: t('women'),
      sizes: t('womenSizes'),
      models: t('womenModels'),
    },
    {
      id: 'men',
      image: '/brands/on/men.jpg',
      title: t('men'),
      sizes: t('menSizes'),
      models: t('menModels'),
    },
  ];

  const promoPoints = [
    { title: t('promo1Title'), body: t('promo1Body') },
    { title: t('promo2Title'), body: t('promo2Body') },
    { title: t('promo3Title'), body: t('promo3Body') },
  ];

  return (
    <div className="overflow-x-clip bg-neutral-50">
      {/* Hero (Folie 1) */}
      <section className="relative isolate flex min-h-[460px] items-end sm:min-h-[560px]">
        <Image
          src="/brands/on/hero.jpg"
          alt=""
          fill
          priority
          unoptimized
          className="object-cover"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/10"
          aria-hidden
        />
        <div className="relative w-full pt-40">
          <div className="mx-auto w-full max-w-6xl px-4 pb-8 sm:pb-12">
            <p className="text-sm font-semibold tracking-[0.25em] text-white/90">{t('badge')}</p>
            <h1 className="mt-2 text-4xl font-extrabold text-white drop-shadow sm:text-6xl">
              {t('title')}
            </h1>
            <p className="mt-3 max-w-3xl text-lg text-white/95 sm:text-xl">{t('subtitle')}</p>
            <p className="mt-2 text-sm font-medium text-white/90 sm:text-base">{t('sizesLine')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href={`/${locale}/shop?brand=on`} className={btnPrimary}>
                {t('btnCatalog')} →
              </Link>
              <Link href={`/${locale}`} className={btnSecondary}>
                ← {t('btnBack')}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Zajednička podloga iza tri sekcije (isti motiv kao na početnoj) */}
      <div className="relative isolate">
        <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
          <div className="sticky top-0 h-screen w-full overflow-hidden">
            <Image
              src="/brands/on/hero.jpg"
              alt=""
              fill
              unoptimized
              className="object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-white/90 via-white/80 to-white/90" />
          </div>
        </div>

      {/* Kollektion (Folie 2) */}
      <section className="px-4 py-12 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <p className="text-center text-sm font-semibold tracking-[0.25em] text-red-600">
            {t('collectionLabel')}
          </p>
          <h2 className="mt-2 text-center text-3xl font-bold text-neutral-900 sm:text-4xl">
            {t('collectionTitle')}
          </h2>
          <p className="mx-auto mt-4 max-w-3xl text-center text-lg text-neutral-700">
            {t('collectionBody')}
          </p>
          <div className="mt-10 grid gap-6 sm:grid-cols-3">
            {groups.map((g) => (
              <div
                key={g.id}
                className="overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-neutral-200/80"
              >
                <div className="relative aspect-[4/3] bg-neutral-100">
                  <Image
                    src={g.image}
                    alt={g.title}
                    fill
                    unoptimized
                    className="object-cover"
                    sizes="(max-width: 640px) 100vw, 33vw"
                  />
                </div>
                <div className="px-5 py-5">
                  <h3 className="text-2xl font-extrabold text-neutral-900">{g.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-red-600">
                    {t('sizesWord')} {g.sizes}
                  </p>
                  <p className="mt-2 text-lg text-neutral-800">{g.models}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Modellbeispiel Nova (Folie 7) */}
      <section className="border-y border-white/60 bg-white/70 px-4 py-12 backdrop-blur-sm sm:py-16">
        <div className="mx-auto max-w-6xl">
          <p className="text-sm font-semibold tracking-[0.25em] text-red-600">
            {t('exampleLabel')}
          </p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-3xl font-bold text-neutral-900 sm:text-4xl">{t('exampleName')}</h2>
              <p className="mt-1 text-sm font-semibold text-neutral-600">{t('exampleMeta')}</p>
            </div>
            <Link href={`/${locale}/shop/on-002-2-004`} className={btnSecondary}>
              {t('exampleView')} →
            </Link>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6">
            {NOVA_COLORS.map((c) => (
              <figure
                key={c.key}
                className="overflow-hidden rounded-2xl bg-neutral-50 shadow-md ring-1 ring-neutral-200/80"
              >
                <div className="relative aspect-[3/4]">
                  <Image
                    src={c.src}
                    alt={t(c.key)}
                    fill
                    unoptimized
                    className="object-cover"
                    sizes="(max-width: 640px) 50vw, 33vw"
                  />
                </div>
                <figcaption className="px-4 py-3 text-base font-semibold text-neutral-900">
                  {t(c.key)}
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="mt-6 text-base font-medium text-neutral-800">{t('exampleColors')}</p>
          <p className="mt-3 max-w-3xl rounded-2xl bg-amber-50 px-5 py-4 text-base text-neutral-800 ring-1 ring-amber-200/70">
            {t('exampleNote')}
          </p>
        </div>
      </section>

      {/* Verkaufsförderung (Folie 13) */}
      <section className="px-4 py-12 sm:py-16">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="text-sm font-semibold tracking-[0.25em] text-red-600">
              {t('promoLabel')}
            </p>
            <h2 className="mt-2 text-3xl font-bold text-neutral-900 sm:text-4xl">
              {t('promoTitle')}
            </h2>
            <p className="mt-4 text-lg text-neutral-700">{t('promoBody')}</p>
            <ul className="mt-6 space-y-4">
              {promoPoints.map((p) => (
                <li key={p.title} className="rounded-2xl bg-white px-5 py-4 shadow-sm ring-1 ring-neutral-200/80">
                  <h3 className="text-lg font-bold text-neutral-900">{p.title}</h3>
                  <p className="mt-1 text-neutral-700">{p.body}</p>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-lg font-medium text-neutral-900">{t('promoCta')}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="relative aspect-[3/4] overflow-hidden rounded-3xl shadow-lg ring-1 ring-neutral-200/80">
              <Image
                src="/brands/on/rack.jpg"
                alt={t('promoTitle')}
                fill
                unoptimized
                className="object-cover"
                sizes="(max-width: 1024px) 50vw, 25vw"
              />
            </div>
            <div className="relative aspect-[3/4] overflow-hidden rounded-3xl bg-white shadow-lg ring-1 ring-neutral-200/80">
              <Image
                src="/brands/on/rack-spiral.jpg"
                alt={t('promoTitle')}
                fill
                unoptimized
                className="object-contain"
                sizes="(max-width: 1024px) 50vw, 25vw"
              />
            </div>
          </div>
        </div>
      </section>

      </div>

      {/* Buttons + napomena */}
      <section className="border-t border-neutral-200 bg-white px-4 py-12">
        <div className="mx-auto max-w-6xl text-center">
          <div className="flex flex-wrap justify-center gap-3">
            <Link href={`/${locale}/shop?brand=on`} className={btnPrimary}>
              {t('btnCatalog')} →
            </Link>
            <Link href={`/${locale}`} className={btnSecondary}>
              ← {t('btnBack')}
            </Link>
          </div>
          <p className="mt-6 text-sm text-neutral-500">{t('disclaimer')}</p>
        </div>
      </section>
    </div>
  );
}
