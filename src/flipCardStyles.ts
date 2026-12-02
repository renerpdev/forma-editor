export const flipCardStyles = `
:where([data-forma-flip-card]) { perspective: 1000px; }
:where([data-forma-flip-rotor]) { width: 100%; min-width: 0; flex: 1 1 auto; border-radius: inherit; background: inherit; gap: inherit; }
:where([data-forma-flip-face="front"]) { display: flex; flex-direction: column; gap: inherit; }
:where([data-forma-flip-face="back"]) { display: grid; place-content: center; padding: clamp(.75rem, 2vw, 1.5rem); text-align: center;
  text-transform: none; letter-spacing: normal; line-height: 1.4; background: inherit; }
:where([data-forma-flip-ready] > [data-forma-flip-rotor], [data-forma-flip-rotor][data-forma-flip-playing]) {
  display: grid; grid-template-columns: minmax(0, 1fr); transform-style: preserve-3d;
}
:where([data-forma-flip-ready] > [data-forma-flip-rotor], [data-forma-flip-rotor][data-forma-flip-playing]) > :where([data-forma-flip-face]) {
  grid-area: 1 / 1; min-width: 0; border-radius: inherit; backface-visibility: hidden; overflow: hidden;
}
:where([data-forma-flip-ready] > [data-forma-flip-rotor], [data-forma-flip-rotor][data-forma-flip-playing]) > :where([data-forma-flip-face="back"]) {
  transform: rotateY(180deg);
}
`;
