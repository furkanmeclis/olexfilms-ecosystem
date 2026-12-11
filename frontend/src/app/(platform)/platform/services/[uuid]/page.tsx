import { PlatformServiceDetailPage } from "@/features/platform-services";

type PageProps = {
  params: Promise<{ uuid: string }>;
};

export default async function Page({ params }: PageProps) {
  const { uuid } = await params;
  return <PlatformServiceDetailPage uuid={uuid} />;
}
