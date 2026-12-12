import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup, signOut } from "firebase/auth";
import { getDatabase } from "firebase/database";
import { getAnalytics, isSupported } from "firebase/analytics";

import firebaseConfig from '../firebase.json';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
isSupported().then((ok) => { if (ok) getAnalytics(app); });

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Realtime Database and get a reference to the service
export const database = getDatabase(app);

// Auth helper functions
export const logInWithGoogle = () => {
    return signInWithPopup(auth, googleProvider);
};

/** Read-only Gmail access, asked only when the user connects Gmail in Finanzas. */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/**
 * Asks Google for Gmail read access with the same account used in the app and
 * returns the OAuth access token (valid ~1h). Never stored outside this tab.
 */
export const connectGmail = async (): Promise<{ accessToken: string; expiresAt: number }> => {
    const provider = new GoogleAuthProvider();
    provider.addScope(GMAIL_SCOPE);
    const user = auth.currentUser;
    if (user?.email) provider.setCustomParameters({ login_hint: user.email });
    const result = user ? await reauthenticateWithPopup(user, provider) : await signInWithPopup(auth, provider);
    const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (!accessToken) throw new Error('Google no devolvió permiso para leer Gmail.');
    return { accessToken, expiresAt: Date.now() + 55 * 60 * 1000 };
};

export const logOut = () => {
    return signOut(auth);
};
