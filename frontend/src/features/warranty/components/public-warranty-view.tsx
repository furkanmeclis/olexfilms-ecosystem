import {
  Ban,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  FileDown,
  Globe,
  MapPin,
  Phone,
  RotateCw,
  SearchX,
  ShieldCheck,
  ShieldX,
  Store,
} from "lucide-react";
import type { ReactNode } from "react";

import { AppLogo } from "@/components/brand/ides-logo";
import { brand } from "@/config/brand";
import {
  LOCALE_NAMES,
  SUPPORTED_LOCALES,
  localeDir,
  type AppLocale,
} from "@/config/i18n";
import { VehicleBrandLogo } from "@/features/vehicle-catalog/components/vehicle-brand-logo";
import {
  dealerMapHref,
  groupWarranties,
  hasActiveWarranty,
  phoneHref,
  publicWarrantyPdfHref,
  sortWarranties,
  warrantyCounts,
  warrantyTerm,
  type PdfNotice,
  type PublicService,
  type PublicServiceWarranty,
  type PublicWarrantyGroup,
  type PublicWarrantyResult,
} from "@/features/warranty/lib/public-warranty";
import {
  progressTone,
  warrantyProgress,
} from "@/features/warranty/lib/warranty-list";
import { formatDate, formatNumber } from "@/lib/i18n/format";
import { translate } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";

export type PublicWarrantyViewProps = {
  result: PublicWarrantyResult;
  locale: AppLocale;
  timeZone: string;
  /** Path of this page without query, for the language links. */
  path: string;
  /** A failed PDF download sent back here (`?pdf=`, TEC-248). */
  pdfNotice?: PdfNotice | null;
  /** Clock of the progress bars (tests). */
  now?: Date;
};

type T = (key: string, params?: Record<string, string | number>) => string;

const FOCUS =
  "focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-0";
const CARD = "bg-card overflow-hidden rounded-2xl border";
/** Vertical Olex lockup of the page head (public/olex-logo-dikey.svg). */
const LOGO_SRC = "/olex-logo-dikey.svg";

/**
 * Public warranty page body (TEC-189; one page per service, TEC-1005; the
 * look of TEC-1353). One brand surface in both colour modes: deep green
 * with dark cards and a gold accent, the tokens of `[data-slot=
 * "public-warranty"]` in theme.css. Renders on the server: no session, no
 * client fetch; the language menu and the dealer contact open with
 * `<details>`, without script. Mobile first, one centred column on desktop,
 * logical properties only (RTL for ar and fa). Screens: the service, not
 * found, rate limited (429) and error.
 */
export function PublicWarrantyView({
  result,
  locale,
  timeZone,
  path,
  pdfNotice = null,
  now,
}: PublicWarrantyViewProps) {
  const t: T = (key, params) => translate(locale, key, params);
  const ctx = { locale, timeZone };
  const retryHref = `${path}?lang=${locale}`;

  let body: ReactNode;
  switch (result.kind) {
    case "ok":
      body = (
        <ServiceBody
          service={result.service}
          locale={locale}
          timeZone={timeZone}
          t={t}
          pdfNotice={pdfNotice}
          now={now}
        />
      );
      break;
    case "not_found":
      body = (
        <Notice
          screen="not-found"
          icon={<SearchX className="size-7" aria-hidden />}
          title={t("warranty.public.not_found_title")}
          text={t("warranty.public.not_found_body")}
        />
      );
      break;
    case "rate_limited":
      body = (
        <Notice
          screen="rate-limited"
          icon={<Clock3 className="size-7" aria-hidden />}
          title={t("warranty.public.rate_limited_title")}
          text={t("warranty.public.rate_limited_body")}
          extra={
            result.retryAfter
              ? t("warranty.public.retry_after", { seconds: result.retryAfter })
              : undefined
          }
          retry={{ href: retryHref, label: t("warranty.public.retry") }}
        />
      );
      break;
    default:
      body = (
        <Notice
          screen="error"
          icon={<CircleAlert className="size-7" aria-hidden />}
          title={t("warranty.public.error_title")}
          text={t("warranty.public.error_body")}
          retry={{ href: retryHref, label: t("warranty.public.retry") }}
        />
      );
  }

  const ok = result.kind === "ok";
  const counts = ok ? warrantyCounts(result.service.warranties) : null;
  // The notice screens carry their own h1.
  const Title = ok ? "h1" : "p";
  return (
    <main
      lang={locale}
      dir={localeDir(locale)}
      data-slot="public-warranty"
      className="min-h-dvh"
    >
      <div className="mx-auto flex w-full max-w-[35rem] flex-col gap-7 px-4 pt-4 pb-10">
        <header className="flex flex-col items-center gap-3.5 text-center">
          <LanguageMenu locale={locale} path={path} t={t} />
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset */}
          <img
            src={LOGO_SRC}
            alt={brand.productName}
            data-slot="brand-logo"
            className={cn("w-auto", ok ? "h-40" : "h-[7.5rem]")}
          />
          <Title className="font-display text-xl font-medium tracking-wide">
            {t("warranty.public.page_title")}
          </Title>
          {counts ? (
            <ul
              data-slot="warranty-summary"
              className="flex flex-wrap justify-center gap-2"
            >
              {counts.active > 0 ? (
                <li
                  data-summary="active"
                  className="inline-flex items-center gap-2 rounded-full bg-emerald-400/15 px-3.5 py-2 text-[0.8125rem] font-semibold text-emerald-200"
                >
                  <ShieldCheck className="size-4" aria-hidden />
                  {t("warranty.public.active_count", {
                    count: formatNumber(counts.active, ctx),
                  })}
                </li>
              ) : null}
              {counts.ended > 0 ? (
                <li
                  data-summary="ended"
                  className="inline-flex items-center gap-2 rounded-full bg-(--warranty-ended) px-3.5 py-2 text-[0.8125rem] font-semibold text-(--warranty-ended-foreground)"
                >
                  <ShieldX className="size-4" aria-hidden />
                  {t("warranty.public.ended_count", {
                    count: formatNumber(counts.ended, ctx),
                  })}
                </li>
              ) : null}
            </ul>
          ) : null}
        </header>
        {body}
        <footer className="text-muted-foreground flex flex-col items-center gap-2 text-center text-xs">
          {ok ? <p>© {result.service.brand.name}</p> : null}
          <p dir="ltr" data-slot="powered-by">
            {brand.poweredByPrefix}{" "}
            <span className="text-foreground font-semibold">
              {brand.poweredBy}
            </span>
          </p>
        </footer>
      </div>
    </main>
  );
}

/**
 * The 15 languages in their own names. `<details>` so it works without
 * script; every link is the same page with `?lang=`.
 */
function LanguageMenu({
  locale,
  path,
  t,
}: {
  locale: AppLocale;
  path: string;
  t: T;
}) {
  return (
    <details data-slot="language-menu" className="group relative self-end">
      <summary
        aria-label={t("warranty.public.language")}
        className={cn(
          "flex h-11 cursor-pointer list-none items-center gap-2 rounded-full border px-3.5 text-sm font-medium [&::-webkit-details-marker]:hidden",
          FOCUS,
        )}
      >
        <Globe className="size-[1.125rem]" aria-hidden />
        <span lang={locale}>{LOCALE_NAMES[locale]}</span>
        <ChevronDown
          className="size-4 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <nav
        aria-label={t("warranty.public.language")}
        className="bg-card absolute end-0 top-13 z-10 grid w-[18.75rem] max-w-[calc(100vw-2rem)] grid-cols-2 gap-0.5 rounded-2xl border p-2 text-start text-sm shadow-lg"
      >
        {SUPPORTED_LOCALES.map((l) => (
          <a
            key={l}
            href={`${path}?lang=${l}`}
            lang={l}
            hrefLang={l}
            aria-current={l === locale ? "true" : undefined}
            className={cn(
              "hover:bg-muted rounded-lg p-3",
              l === locale && "bg-muted font-semibold",
              FOCUS,
            )}
          >
            {LOCALE_NAMES[l]}
          </a>
        ))}
      </nav>
    </details>
  );
}

const STATUS_KEYS: Record<PublicServiceWarranty["status"], string> = {
  active: "warranty.public.status.active",
  expired: "warranty.public.status.expired",
  void: "warranty.public.status.void",
};

const STATUS_ICON = { active: Check, expired: Clock3, void: Ban } as const;

/** Status is never colour alone: every badge has its own icon and text. */
function StatusBadge({
  status,
  t,
}: {
  status: PublicServiceWarranty["status"];
  t: T;
}) {
  const Icon = STATUS_ICON[status];
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        status === "active"
          ? "bg-emerald-400/15 text-emerald-300"
          : "bg-(--warranty-ended) text-(--warranty-ended-foreground)",
      )}
    >
      <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />
      <span>{t(STATUS_KEYS[status])}</span>
    </span>
  );
}

/**
 * Elapsed share of start → end of an active warranty: green, gold in the
 * last 30 days. Server rendered, so it is a plain bar; it grows along the
 * inline axis (right-to-left in RTL).
 */
function PublicProgress({
  percent,
  soon,
  t,
}: {
  percent: number;
  soon: boolean;
  t: T;
}) {
  return (
    <div
      data-slot="warranty-progress"
      data-percent={percent}
      data-tone={soon ? "warning" : "success"}
      className="bg-foreground/15 h-2 w-full overflow-hidden rounded-full"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={t("warranty.progress.aria")}
    >
      <div
        className={cn(
          "h-full rounded-full",
          soon ? "bg-primary" : "bg-emerald-400",
        )}
        style={{ inlineSize: `${percent}%` }}
      />
    </div>
  );
}

function Section({
  slot,
  title,
  children,
}: {
  slot: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section data-slot={slot} className="flex flex-col gap-3">
      <h2 className="font-display text-center text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

function WarrantyItem({
  warranty,
  locale,
  timeZone,
  t,
  now,
}: {
  warranty: PublicWarrantyGroup;
  locale: AppLocale;
  timeZone: string;
  t: T;
  now?: Date;
}) {
  const ctx = { locale, timeZone };
  const active = warranty.status === "active";
  const progress = warrantyProgress(warranty.start_at, warranty.end_at, now);
  const soon = progressTone(warranty.status, progress) === "warning";
  const term = warrantyTerm(warranty.start_at, warranty.end_at);
  return (
    <li
      data-slot="warranty-item"
      data-warranty-status={warranty.status}
      className={CARD}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <AppLogo
          className={cn("h-9 w-auto shrink-0", !active && "opacity-70")}
        />
        {warranty.category ? (
          <span className="font-display text-muted-foreground min-w-0 text-end text-[0.9375rem] font-medium break-words">
            {warranty.category}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-3.5 border-t p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-[1.0625rem] leading-6 font-semibold break-words">
            {warranty.product.name}
            {warranty.count > 1 ? (
              <span
                data-slot="warranty-count"
                className="text-muted-foreground ms-2 text-sm font-normal"
              >
                {t("warranty.public.merged_count", {
                  count: formatNumber(warranty.count, ctx),
                })}
              </span>
            ) : null}
          </h3>
          <StatusBadge status={warranty.status} t={t} />
        </div>
        {active ? (
          <PublicProgress percent={progress.percent} soon={soon} t={t} />
        ) : null}
        <dl className="grid grid-cols-3 gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">
              {t("warranty.public.start")}
            </dt>
            <dd className="text-[0.9375rem] font-semibold break-words">
              {formatDate(warranty.start_at, ctx, "medium")}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col items-center gap-0.5 text-center">
            {term ? (
              <>
                <dt className="text-muted-foreground text-xs">
                  {t("warranty.detail.period")}
                </dt>
                <dd
                  data-slot="warranty-term"
                  className="font-display text-primary text-lg leading-[1.375rem] font-semibold"
                >
                  {formatNumber(term.value, ctx, {
                    style: "unit",
                    unit: term.unit,
                    unitDisplay: "long",
                  })}
                </dd>
              </>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-0.5 text-end">
            <dt className="text-muted-foreground text-xs">
              {t("warranty.public.end")}
            </dt>
            <dd
              className={cn(
                "text-[0.9375rem] font-semibold break-words",
                soon && "text-primary",
              )}
            >
              {formatDate(warranty.end_at, ctx, "medium")}
            </dd>
          </div>
        </dl>
      </div>
    </li>
  );
}

function ServiceBody({
  service,
  locale,
  timeZone,
  t,
  pdfNotice,
  now,
}: {
  service: PublicService;
  locale: AppLocale;
  timeZone: string;
  t: T;
  pdfNotice: PdfNotice | null;
  now?: Date;
}) {
  const v = service.vehicle;
  const vehicleName = [v.brand_name, v.model_name].filter(Boolean).join(" ");
  const plate = v.plate ?? v.plate_masked;
  const warranties = groupWarranties(sortWarranties(service.warranties));
  return (
    <div data-screen="warranty" className="flex flex-col gap-7">
      <Section slot="vehicle" title={t("warranty.public.vehicle")}>
        <div className={CARD}>
          <div className="flex flex-col items-center gap-2.5 px-4 pt-5 pb-4 text-center">
            <VehicleBrandLogo
              uuid={v.brand_logo_uuid}
              name={v.brand_name}
              height={56}
              className="rounded-full"
            />
            <div className="flex min-w-0 flex-col items-center">
              <span className="font-display text-xl font-semibold break-words">
                {vehicleName}
              </span>
              {v.model_year || service.package ? (
                <span className="text-muted-foreground flex flex-wrap justify-center gap-x-2 text-sm">
                  {v.model_year ? (
                    <span>
                      {formatNumber(
                        v.model_year,
                        { locale, timeZone },
                        {
                          useGrouping: false,
                        },
                      )}
                    </span>
                  ) : null}
                  {service.package ? (
                    <span dir="auto" data-slot="vehicle-package">
                      {service.package}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
          </div>
          <dl className="bg-border grid grid-cols-2 gap-px border-t">
            <Cell
              label={t("warranty.public.service_no")}
              className={plate ? undefined : "col-span-2"}
            >
              <span dir="ltr" className="font-mono" data-slot="service-no">
                {service.service_no}
              </span>
            </Cell>
            {plate ? (
              <Cell label={t("warranty.public.plate")}>
                <span dir="ltr" className="inline-flex items-center gap-2">
                  {v.plate_country ? (
                    <span
                      data-slot="plate-country"
                      className="rounded-sm bg-blue-700 px-1.5 text-[0.6875rem] leading-4 font-bold text-white"
                    >
                      {v.plate_country}
                    </span>
                  ) : null}
                  <span data-slot="plate" className="font-mono tracking-wider">
                    {plate}
                  </span>
                </span>
              </Cell>
            ) : null}
          </dl>
        </div>
      </Section>

      <Section slot="warranties" title={t("warranty.public.warranties")}>
        <ul className="flex flex-col gap-3">
          {warranties.map((w) => (
            <WarrantyItem
              key={w.public_code}
              warranty={w}
              locale={locale}
              timeZone={timeZone}
              t={t}
              now={now}
            />
          ))}
        </ul>
      </Section>

      <Section slot="dealer" title={t("warranty.public.dealer")}>
        <DealerCard dealer={service.dealer} t={t} />
      </Section>

      {hasActiveWarranty(service) ? (
        <div className="flex flex-col gap-3">
          <a
            data-slot="pdf-download"
            href={publicWarrantyPdfHref(service.service_no, locale, timeZone)}
            rel="nofollow noreferrer"
            className={cn(
              "bg-foreground text-background flex min-h-13 w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-center text-[0.9375rem] font-bold",
              FOCUS,
            )}
          >
            <FileDown className="size-[1.125rem] shrink-0" aria-hidden />
            {t("warranty.public.download_pdf")}
          </a>
          {pdfNotice ? (
            <p
              data-slot="pdf-notice"
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-(--warranty-ended) px-3 py-2.5 text-[0.8125rem] font-medium text-(--warranty-ended-foreground)"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {t(
                  pdfNotice === "rate_limited"
                    ? "warranty.public.rate_limited_body"
                    : "warranty.public.error_body",
                )}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The dealer: name and city always; with a phone, an address or a map
 * point (TEC-1353) the card opens from the round phone button to the
 * contact. The button is icon-only so the name keeps the whole row.
 */
function DealerCard({ dealer, t }: { dealer: PublicService["dealer"]; t: T }) {
  const mapHref = dealerMapHref(dealer);
  const ident = (
    <>
      <span className="bg-muted text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
        <Store className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-start">
        <span className="font-semibold break-words">{dealer.name}</span>
        {dealer.city ? (
          <span className="text-muted-foreground text-sm">{dealer.city}</span>
        ) : null}
      </span>
    </>
  );
  if (!dealer.phone && !mapHref) {
    return (
      <div className={cn(CARD, "flex items-center gap-3 p-4")}>{ident}</div>
    );
  }
  const action = cn(
    "bg-muted/60 hover:bg-muted flex min-h-13 items-center justify-center gap-2 px-3 py-2 text-sm font-semibold",
    FOCUS,
  );
  return (
    <details data-slot="dealer-contact" className={CARD}>
      <summary
        aria-label={`${dealer.name}: ${t("warranty.public.contact")}`}
        className={cn(
          "flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden",
          FOCUS,
        )}
      >
        {ident}
        <span className="border-primary/60 text-primary flex size-11 shrink-0 items-center justify-center rounded-full border">
          <Phone className="size-5" aria-hidden />
        </span>
      </summary>
      {dealer.address ? (
        <div className="flex flex-col gap-0.5 border-t px-4 py-3">
          <span className="text-muted-foreground text-xs">
            {t("warranty.public.address")}
          </span>
          <span data-slot="dealer-address" className="text-sm break-words">
            {dealer.address}
          </span>
        </div>
      ) : null}
      <div
        className={cn(
          "bg-border grid gap-px border-t",
          dealer.phone && mapHref ? "grid-cols-2" : "grid-cols-1",
        )}
      >
        {dealer.phone ? (
          <a
            data-slot="dealer-phone"
            href={phoneHref(dealer.phone)}
            className={action}
          >
            <Phone
              className="text-primary size-[1.125rem] shrink-0"
              aria-hidden
            />
            <span dir="ltr">{dealer.phone}</span>
          </a>
        ) : null}
        {mapHref ? (
          <a
            data-slot="dealer-map"
            href={mapHref}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={action}
          >
            <MapPin
              className="text-primary size-[1.125rem] shrink-0"
              aria-hidden
            />
            {t("warranty.public.open_map")}
          </a>
        ) : null}
      </div>
    </details>
  );
}

function Cell({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "bg-card flex min-w-0 flex-col gap-0.5 px-4 py-3",
        className,
      )}
    >
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-[0.9375rem] font-semibold break-words">{children}</dd>
    </div>
  );
}

function Notice({
  screen,
  icon,
  title,
  text,
  extra,
  retry,
}: {
  screen: string;
  icon: ReactNode;
  title: string;
  text: string;
  extra?: string;
  retry?: { href: string; label: string };
}) {
  return (
    <section
      data-screen={screen}
      role={screen === "error" ? "alert" : undefined}
      className={cn(
        CARD,
        "flex flex-col items-center gap-3 px-5 py-7 text-center",
      )}
    >
      <span className="bg-muted text-primary flex size-14 items-center justify-center rounded-full">
        {icon}
      </span>
      <h1 className="font-display text-xl font-medium">{title}</h1>
      <p className="text-muted-foreground text-sm">{text}</p>
      {extra ? (
        <p className="text-primary text-sm font-semibold">{extra}</p>
      ) : null}
      {retry ? (
        <a
          data-slot="retry"
          href={retry.href}
          className={cn(
            "hover:bg-muted mt-2 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-5 py-2 text-sm font-semibold",
            FOCUS,
          )}
        >
          <RotateCw className="size-[1.125rem]" aria-hidden />
          {retry.label}
        </a>
      ) : null}
    </section>
  );
}

/**
 * Loading screen of the route (loading.tsx): the head and three card
 * placeholders on the same surface. No text, so it needs no language.
 */
export function PublicWarrantySkeleton() {
  return (
    <main data-slot="public-warranty" className="min-h-dvh" aria-busy="true">
      <div
        data-screen="loading"
        role="status"
        className="mx-auto flex w-full max-w-[35rem] animate-pulse flex-col items-center gap-7 px-4 pt-4 pb-10"
      >
        <div className="bg-card h-11 w-32 self-end rounded-full border" />
        {/* eslint-disable-next-line @next/next/no-img-element -- static brand asset */}
        <img src={LOGO_SRC} alt={brand.productName} className="h-40 w-auto" />
        <div className={cn(CARD, "h-40 w-full")} />
        <div className={cn(CARD, "h-44 w-full")} />
        <div className={cn(CARD, "h-20 w-full")} />
      </div>
    </main>
  );
}
