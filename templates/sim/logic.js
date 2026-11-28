/* logic/__ID__.js — the model of the "__TITLE__" sim. Pure functions only: no DOM, no drawing, no OS.h / OS.s.
   It runs in Node for the tests (tests/sims/__ID__.test.js) and in the browser for the view (js/views/__ID__.js).

   Usual shape: one function that takes the user's inputs and returns the whole run as an array of frames,
   one frame per step the player shows. Each frame holds everything the view needs to draw that step, plus
   `msg`: the sentence that explains the step (HTML allowed). */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  // TODO: replace this example (a counter) with the real model.
  LG.__ID__Run = function (n) {
    const frames = [];
    let total = 0;
    for (let i = 1; i <= n; i++) {
      total += i;
      frames.push({ i, total, msg: `Add ${i}: the total is now <b>${total}</b>.` });
    }
    return frames;
  };
})(typeof window !== 'undefined' ? window : globalThis);
