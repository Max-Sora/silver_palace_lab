import './storage/legacyEquipment'
import { createApp } from 'vue'
import './styles/theme.css'
import './styles/decision.css'
import App from './App.vue'

export function mountApp() {
  createApp(App).mount('#app')
}
