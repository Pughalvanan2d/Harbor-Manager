import { Game } from './engine/Game.js';

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    throw new Error('Harbor Manager failed to initialize: #game-canvas not found.');
  }

  const game = new Game(canvas);
  game.init();
});
