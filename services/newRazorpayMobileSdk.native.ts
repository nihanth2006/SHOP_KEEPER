import { NativeModules } from '@/theme/newThemedReactNative';
import {
  classifyRazorpaySdkError,
  type RazorpaySdkExecutionResult,
  type RazorpaySdkOptionsPayload,
} from './newRazorpayCheckoutContract';

const NOT_IN_THIS_BUILD =
  'Online payment is not available in Expo Go. Use the installed MA INTI PACHALLU app (development or store build) to pay. You have not been charged.';

export async function openRazorpayMobileCheckout(
  options: RazorpaySdkOptionsPayload
): Promise<RazorpaySdkExecutionResult> {
  // The library creates a native event emitter as soon as it is loaded, which stops the app in Expo Go (it has no
  // Razorpay native code). So it is loaded only here, and only when this build really contains the native module.
  if (!NativeModules.RNRazorpayCheckout) {
    return { status: 'failed', message: NOT_IN_THIS_BUILD };
  }
  try {
    const RazorpayCheckout = require('react-native-razorpay').default;
    const response = await RazorpayCheckout.open({
      ...options,
      amount: String(options.amount),
    });

    const paymentId = String(response?.razorpay_payment_id || '').trim();
    const orderId = String(response?.razorpay_order_id || options.order_id || '').trim();
    const signature = String(response?.razorpay_signature || '').trim();

    if (!paymentId || !signature) {
      return {
        status: 'failed',
        message: 'Razorpay returned an incomplete payment response.',
      };
    }

    return {
      status: 'success',
      razorpayPaymentId: paymentId,
      razorpayOrderId: orderId,
      razorpaySignature: signature,
    };
  } catch (err: any) {
    const classified = classifyRazorpaySdkError(err);
    if (classified.cancelled) {
      return {
        status: 'cancelled',
        message: classified.message,
      };
    }
    return {
      status: 'failed',
      code: classified.code,
      message: classified.message,
    };
  }
}
