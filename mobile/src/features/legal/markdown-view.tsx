import { Linking, View } from 'react-native';

import { type Part, toBlocks } from '@/features/announcements/lib';
import { Text } from '@/ui/text';

function Inline({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.url ? (
          <Text
            key={i}
            variant="body"
            tone="primary"
            accessibilityRole="link"
            className="underline"
            onPress={() => void Linking.openURL(p.url!).catch(() => undefined)}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/** Admin Markdown (headings, lists, paragraphs, safe links) as native text. */
export function MarkdownView({ source }: { source: string }) {
  const blocks = toBlocks(source, 'markdown');
  return (
    <View className="gap-3">
      {blocks.map((b, i) =>
        b.kind === 'heading' ? (
          // Later headings open a new part: a hairline above them.
          <Text
            key={i}
            variant="headline"
            accessibilityRole="header"
            selectable
            className={i > 0 ? 'mt-1.5 border-t border-border pt-3' : undefined}>
            <Inline parts={b.parts} />
          </Text>
        ) : b.kind === 'bullet' ? (
          <View key={i} className="flex-row gap-2.5">
            {b.marker ? (
              <Text className="text-[15px] leading-[23px] text-secondary-foreground">{b.marker}</Text>
            ) : (
              <View className="mt-[9px] size-1.5 rounded-full bg-primary" />
            )}
            <Text selectable className="flex-1 text-[15px] leading-[23px] text-secondary-foreground">
              <Inline parts={b.parts} />
            </Text>
          </View>
        ) : (
          <Text key={i} selectable className="text-[15px] leading-[23px] text-secondary-foreground">
            <Inline parts={b.parts} />
          </Text>
        ),
      )}
    </View>
  );
}
