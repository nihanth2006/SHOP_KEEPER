import React from 'react';
import { Pressable, StyleSheet, Text, View } from '@/theme/newThemedReactNative';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '@/constants/theme';
import NewFreshItem from '@/components/motion/newFreshItem';

/** Shown above the composer when a message arrives while the reader is further up in the conversation. */
export default function NewMessageJump({ count, onPress }: { count: number; onPress: () => void }) {
  if (count <= 0) return null;
  return (
    <View style={st.wrap} pointerEvents="box-none">
      <NewFreshItem fresh>
        <Pressable onPress={onPress} style={st.chip} accessibilityRole="button" accessibilityLabel={`Show ${count} new message${count === 1 ? '' : 's'}`} testID="chat-new-message-chip">
          <Ionicons name="arrow-down" size={14} color="#FFFFFF" />
          <Text style={st.text}>{count === 1 ? 'New message' : `${count} new messages`}</Text>
        </Pressable>
      </NewFreshItem>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, minHeight: 36, borderRadius: 999, backgroundColor: '#075B25' },
  text: { fontFamily: Fonts.sansBold, fontSize: 12.5, color: '#FFFFFF' },
});
