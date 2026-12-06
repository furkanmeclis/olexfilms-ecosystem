import { NativeTabs } from 'expo-router/native-tabs';
import { useTranslation } from 'react-i18next';

import { useTabTint } from '@/features/shell/tab-tint';
import { useWorkplaceBar } from '@/features/shell/workplace-bar';

/**
 * Dealer space. Measuring sits in the tab bar for everyone who can create a
 * service (decision 2026-10-16); others get Stock in that slot instead.
 * Center sales staff (TEC-1068, `isSalesWorkplace`) get Home, Orders,
 * Services, Scan, Menu; center_owner and center_staff also keep Measure
 * (TEC-1222), center_sales has no `services.write` and no Measure tab.
 */
export default function BayiTabs() {
  const tint = useTabTint();
  const { t } = useTranslation('nav');
  const bar = useWorkplaceBar();
  return (
    <NativeTabs tintColor={tint}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
        <NativeTabs.Trigger.Label>{t('home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="orders" hidden={!bar.orders}>
        <NativeTabs.Trigger.Icon sf="cart.fill" md="shopping_cart" />
        <NativeTabs.Trigger.Label>{t('orders')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="services" hidden={!bar.services}>
        <NativeTabs.Trigger.Icon sf="wrench.and.screwdriver.fill" md="build" />
        <NativeTabs.Trigger.Label>{t('services')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="scan" hidden={!bar.scan}>
        <NativeTabs.Trigger.Icon sf="qrcode.viewfinder" md="qr_code_scanner" />
        <NativeTabs.Trigger.Label>{t('scan')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="measure" hidden={!bar.measure}>
        <NativeTabs.Trigger.Icon sf="gauge.with.needle.fill" md="speed" />
        <NativeTabs.Trigger.Label>{t('measure')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="stock" hidden={!bar.stock}>
        <NativeTabs.Trigger.Icon sf="shippingbox.fill" md="inventory_2" />
        <NativeTabs.Trigger.Label>{t('stock')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="menu">
        <NativeTabs.Trigger.Icon sf="line.3.horizontal" md="menu" />
        <NativeTabs.Trigger.Label>{t('menu')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
