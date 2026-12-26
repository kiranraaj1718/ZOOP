import { mount } from 'svelte';
import App from './App.svelte';
import { registerServiceWorker } from './pwa.js';
import { reportErrors } from './services/errorReports.js';
import './styles/app.css';

registerServiceWorker();
reportErrors();

export default mount(App, { target: document.getElementById('app') });
