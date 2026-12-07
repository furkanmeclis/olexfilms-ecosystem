import { Stack } from 'expo-router';

import { TabStack } from './tab-stack';

/**
 * Stack of a staff home tab: the home draws its own hero (`HomeHero`), so its
 * native header never mounts; the screens pushed on top keep theirs.
 */
export function HomeStack() {
  return (
    <TabStack>
      <Stack.Screen name="index" options={{ headerShown: false, headerLargeTitle: false }} />
    </TabStack>
  );
}
