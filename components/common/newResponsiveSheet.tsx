import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StillPressable, StyleSheet, Text, View, useWindowDimensions } from '@/theme/newThemedReactNative';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Burgundy, Fonts, Radii } from '@/constants/theme';
import { sheetLayout } from '@/services/newSheetLayoutRules';

/** A bottom sheet on phones and a centred dialog on wide screens. The height follows the visible window, so it shrinks with the keyboard. */
export default function NewResponsiveSheet({ visible, title, onClose, children, testID }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode; testID?: string }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const l = sheetLayout(width, height);
  return (
    <Modal visible={visible} transparent animationType={l.dialog ? 'fade' : 'slide'} onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={[st.backdrop, l.dialog ? st.centre : st.bottom]} onPress={onClose}>
          <StillPressable
            style={[st.sheet, { width: l.width, maxHeight: l.maxHeight }, l.dialog ? st.dialog : [st.docked, { paddingBottom: 12 + insets.bottom }]]}
            onPress={(e: any) => e.stopPropagation()} testID={testID}>
            <View style={st.head}>
              <Text style={st.title} numberOfLines={2}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" testID={testID ? `${testID}-close` : undefined}><Text style={st.close}>Close</Text></Pressable>
            </View>
            {children}
          </StillPressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  bottom: { justifyContent: 'flex-end', paddingTop: 24 },
  centre: { justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: '#F1FBEA', padding: 16, gap: 10, overflow: 'hidden', borderWidth: 1, borderColor: Burgundy.glassBorderStrong },
  docked: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderBottomWidth: 0 },
  dialog: { borderRadius: Radii.xl },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 32 },
  title: { flex: 1, fontFamily: Fonts.serif, fontSize: 19, color: Burgundy.cream },
  close: { fontFamily: Fonts.sansBold, fontSize: 14, color: Burgundy.goldLight },
});
