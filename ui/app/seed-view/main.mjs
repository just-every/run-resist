import './shell.css';
import './panels.css';
import {mountEclipse} from './eclipse/index.mjs';
import {mountRecording} from './recorded.mjs';

const root = document.querySelector('#resist');
const frameData = document.querySelector('#resist-frame');
const initial = JSON.parse(frameData.textContent);
frameData.remove();

document.title = 'Resist';
if (root.dataset.live === 'true') mountEclipse(root,initial,{
  hosted:root.dataset.hosted === 'true',unavailable:root.dataset.unavailable === 'true',
});
else mountRecording(root,initial);
