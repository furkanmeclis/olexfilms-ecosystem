import { PublicWarrantySkeleton } from "@/features/warranty/components/public-warranty-view";

/** Shown while the server looks the code up (TEC-1353). */
export default function PublicWarrantyLoading() {
  return <PublicWarrantySkeleton />;
}
