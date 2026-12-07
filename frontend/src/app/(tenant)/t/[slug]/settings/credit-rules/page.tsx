"use client";

import { useParams } from "next/navigation";

import { CreditRulesPage } from "@/features/credit-rules";

export default function Page() {
  const params = useParams<{ slug: string }>();
  return <CreditRulesPage slug={String(params.slug ?? "")} />;
}
