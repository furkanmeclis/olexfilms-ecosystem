import { useModule } from '@/core/modules';
import { scanInBar, workplaceTabs } from '@/core/sales-profile';
import { useCan, useSalesWorkplace } from '@/core/spaces';

/**
 * Visible tabs of the workplace bar (`bayi`), shared by the tab layout and
 * the home screen: when the bar is full, Scan leaves it and the home shows a
 * Scan shortcut instead.
 */
export function useWorkplaceBar() {
  const sales = useSalesWorkplace();
  const writes = useCan('services.write');
  const canStock = useCan('stock.read');
  const slots = workplaceTabs({ sales, can: (p) => (p === 'services.write' ? writes : p === 'stock.read' ? canStock : false) });
  // Roles without services or stock (center/dealer accounting) lose those tabs instead of a 403.
  const services = useCan('services.read');
  // A switched-off module loses its tab (module flags, TEC-1023).
  const measurements = useModule('measurements');
  const stock = useModule('stock');
  const orders = useModule('orders');
  const bar = {
    orders: slots.orders && orders,
    services,
    measure: slots.measure && measurements,
    stock: slots.stock && stock,
  };
  // Home and Menu are always there.
  const others = 2 + Object.values(bar).filter(Boolean).length;
  return { ...bar, scan: scanInBar(others) };
}
