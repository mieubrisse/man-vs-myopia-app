import { initializeApp } from 'firebase/app';
import { getAnalytics } from 'firebase/analytics';
import { initializeFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getAuth, connectAuthEmulator } from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyCO1XR2yqK249cv4he7u9kfKY2yn-23clM',
  authDomain: 'myopia-data-streams.firebaseapp.com',
  projectId: 'myopia-data-streams',
  storageBucket: 'myopia-data-streams.firebasestorage.app',
  messagingSenderId: '546263451191',
  appId: '1:546263451191:web:f3177e1254565e5bdc21b2',
  measurementId: 'G-HT81VC67L9',
};

export const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
analytics.app.automaticDataCollectionEnabled = true;

// Optional fields, such as a test's lux reading, reach storage as undefined. By default Firestore
// refuses the whole document over one of those, which lost every test taken without a lux device.
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true });
export const auth = getAuth(app);

export const IS_USING_EMULATORS = process.env.NODE_ENV === 'development';
export const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099';

if (IS_USING_EMULATORS) {
  console.log('Using local emulator');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectAuthEmulator(auth, AUTH_EMULATOR_URL);
}
