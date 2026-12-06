"use client";

import { useParams } from "next/navigation";

import { TeamListPage } from "@/features/accounts";

export default function Page() {
  const params = useParams<{ slug: string }>();
  return <TeamListPage slug={String(params.slug ?? "")} />;
}
