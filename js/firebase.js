import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCUw5k1yR83vDlKPISZNJu0ywxUZ-IAkJU",
  authDomain: "chivabono-pro.firebaseapp.com",
  projectId: "chivabono-pro",
  storageBucket: "chivabono-pro.firebasestorage.app",
  messagingSenderId: "70154167947",
  appId: "1:70154167947:web:5cfcdfa636c427829e968e"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
export const estadoDocRef = doc(db, "chivabono", "estado_principal");

export { signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged, setDoc, onSnapshot };
