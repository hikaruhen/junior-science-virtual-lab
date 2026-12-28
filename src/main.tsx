import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

import { labs } from './gradeNine'
import { GradeNineLab } from './GradeNineLab'

const params = new URLSearchParams(location.search)
const lab = labs.find(item => item.id === params.get('unit')?.toUpperCase())
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {lab ? <GradeNineLab lab={lab} sub={Number(params.get('sub'))}/> : <App />}
  </StrictMode>,
);
