import React from 'react';
import { Redirect } from 'expo-router';

/** Plant Settings & Audit was removed from the app; old links land on More. Stored audit data is untouched. */
export default function RemovedManufacturerSettings() {
  return <Redirect href="/manufacturer/(tabs)/more" />;
}
