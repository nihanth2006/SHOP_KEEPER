import React from 'react';
import { Redirect } from 'expo-router';

/** Customer complaints screen removed from the customer app; old links land here. The stored data is untouched. */
export default function RemovedCustomerScreen() {
  return <Redirect href="/customer/support" />;
}
