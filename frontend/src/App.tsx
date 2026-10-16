import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AuthProvider } from './lib/AuthContext'
import { Bilan } from './pages/Bilan'
import { Connexion } from './pages/Connexion'
import { Defis } from './pages/Defis'
import { Suivi } from './pages/Suivi'
import { TableauDeBord } from './pages/TableauDeBord'

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Connexion />} />
          <Route element={<Layout />}>
            <Route path="/tableau-de-bord" element={<TableauDeBord />} />
            <Route element={<ProtectedRoute />}>
              <Route path="/bilan" element={<Bilan />} />
              <Route path="/defis" element={<Defis />} />
              <Route path="/suivi" element={<Suivi />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
