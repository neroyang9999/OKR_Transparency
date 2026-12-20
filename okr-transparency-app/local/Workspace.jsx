'use client'
import dynamic from 'next/dynamic'
import './overlay.css'
const App = dynamic(()=>import('./main'),{ssr:false})
export default function Workspace(){return <App/>}
