import './src/backgroundTracking';
import { registerRootComponent } from 'expo';
import { createElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import App from './App';

// SafeAreaProvider measures the status bar and Android's navigation bar, so screens keep clear of
// them on phones that draw edge to edge.
registerRootComponent(() => createElement(SafeAreaProvider, null, createElement(App)));
