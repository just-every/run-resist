export const style = `
:root{color-scheme:dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;color:#f0edf6;background:#0b0b13;font-synthesis:none;-webkit-font-smoothing:antialiased}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;position:relative;isolation:isolate;--gutter:clamp(24px,6vw,100px)}
header{height:84px;display:flex;align-items:center;margin-inline:var(--gutter);border-bottom:1px solid #b9b1ff20}
.mark{height:26px;width:26px;position:relative;border:1px solid #9b91ce;border-radius:50%;box-shadow:0 0 12px #a890ff21}
.mark::before,.mark::after{content:"";position:absolute;inset:4px 7px;border:1px solid #d2c8ff;border-radius:50%;transform:rotate(43deg)}
.mark::after{transform:rotate(-43deg)}
.sky{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none;background:radial-gradient(ellipse at 78% 46%,#23253f 0%,#141626 30%,transparent 62%),linear-gradient(118deg,#0c0c15 6%,#10101d 60%,#101321)}
.stars{position:absolute;inset:0;background:
radial-gradient(1.2px 1.2px at 15% 24%,#9a99c6 56%,transparent),
radial-gradient(1px 1px at 27% 16%,#8283a2 56%,transparent),
radial-gradient(1.2px 1.2px at 45% 26%,#bcb6d6 56%,transparent),
radial-gradient(1.5px 1.5px at 63% 18%,#d2cdee 56%,transparent),
radial-gradient(1px 1px at 74% 12%,#8189ae 56%,transparent),
radial-gradient(1.3px 1.3px at 91% 24%,#a0a5d2 56%,transparent),
radial-gradient(1.5px 1.5px at 91% 67%,#e1e0f4 56%,transparent),
radial-gradient(1px 1px at 97% 78%,#9690b5 56%,transparent),
radial-gradient(1px 1px at 73% 84%,#9b99ac 56%,transparent),
radial-gradient(1.4px 1.4px at 55% 78%,#a2a2cb 56%,transparent),
radial-gradient(1px 1px at 24% 88%,#9393b6 56%,transparent),
radial-gradient(1px 1px at 7% 74%,#8d86a8 56%,transparent)}
.orb{position:absolute;width:clamp(290px,32vw,480px);aspect-ratio:1;left:72%;top:49%;transform:translate(-50%,-50%) rotate(-22deg);border-radius:50%;
background:conic-gradient(from 210deg,#141422 0deg,#28293e 70deg,#575972 118deg,#c7c6e2 149deg,#faf4e8 171deg,#d7cee0 186deg,#696883 214deg,#282b42 258deg,#141422 320deg);
box-shadow:5px -9px 36px -11px #a3a3df61,15px -18px 75px -19px #989adc42,15px -28px 140px -25px #8d97d62e}
.orb::before{content:"";position:absolute;inset:1.8% .45% .12% .08%;border-radius:50%;background:radial-gradient(ellipse at 84% 6%,#454356 0%,#262433 12%,#171623 34%,#10101a 59%,#0b0c14 82%);box-shadow:inset -2px 2px 7px #7470812b}
main{width:min(100%,1500px);margin-inline:auto;min-height:calc(100svh - 84px);padding:clamp(85px,15vh,170px) var(--gutter);display:flex;align-items:center}
section{width:min(100%,390px)}
h1{font:italic 400 clamp(74px,8.1vw,120px)/.94 Georgia,"Times New Roman",serif;letter-spacing:-.06em;margin:0 0 20px -3px;text-shadow:0 1px 18px #8b70f043}
.intro{margin:0;color:#c5c2d4;font-size:clamp(16px,1.4vw,20px);line-height:1.55;letter-spacing:-.015em}
nav{margin:36px 0 27px;display:flex;flex-direction:column;align-items:flex-start;gap:12px}
a,summary{touch-action:manipulation}
a{color:inherit;text-decoration:none}
.primary,.business{display:inline-flex;align-items:center;justify-content:space-between;gap:24px;min-height:46px}
.primary{background:#dbd7ff;color:#171524;padding:0 18px;border-radius:8px;font-size:15px;font-weight:650;box-shadow:inset 0 1px 0 #fff9}
.primary:hover{background:#ebe7ff}
.primary span{font-size:20px;font-weight:400}
.business{color:#d0cce5;font-size:14px;gap:8px}
.business:hover{text-decoration:underline;text-underline-offset:4px}
.business span{color:#bab3ce}
details{max-width:345px;border-top:1px solid #b5b1d136;color:#c5c2d4;font-size:14px;line-height:1.55}
summary{width:fit-content;min-height:48px;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13px}
summary::-webkit-details-marker{display:none}
summary::before{content:"";width:6px;height:6px;border:solid #ada7c4;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
details[open] summary::before{transform:rotate(45deg)}
details p{margin:0 0 14px}
pre{margin:0 0 14px;padding:12px 14px;background:#171724;border:1px solid #323047;border-radius:6px;color:#e2dff6;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace}
:focus-visible{outline:2px solid #c7c1ff;outline-offset:5px}
@media(min-width:1500px){header{margin-inline:max(var(--gutter),calc((100% - 1500px)/2 + var(--gutter)))}}
@media(max-width:740px){
  header{height:66px}.mark{height:24px;width:24px}
  .sky{background:radial-gradient(ellipse 110% 48% at 78% 20%,#24263f,transparent 78%),#0c0d17}
  .orb{width:clamp(144px,38vw,225px);top:clamp(112px,17svh,162px);left:73%;transform:translate(-50%,0) rotate(-22deg)}
  main{min-height:calc(100svh - 66px);align-items:flex-start;padding-top:clamp(248px,39svh,355px);padding-bottom:40px}
  h1{font-size:clamp(72px,14vw,98px);margin-bottom:13px}.intro{font-size:16px}
  nav{margin:25px 0 12px;gap:4px}section{width:min(100%,400px)}
}
@media(max-width:740px) and (max-height:700px){
  .orb{width:130px;top:90px}main{padding-top:185px}
}
@media(max-width:370px){body{--gutter:20px}.intro{font-size:15px}}
@media(forced-colors:active){.primary{border:1px solid ButtonText}.orb,.stars{display:none}}
`;
