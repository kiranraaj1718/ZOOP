import { mount } from 'svelte';
import App from './App.svelte';
import { registerServiceWorker } from './pwa.js';
import './styles/app.css';

registerServiceWorker();

export default mount(App, { target: document.getElementById('app') });
