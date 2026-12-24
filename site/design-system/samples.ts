/** One entry for each component in src/design/components.css: what it is for, and markup that is both shown and drawn. */
export const samples: { id: string; title: string; text: string; html: string }[] = [
  {
    id: 'buttons', title: 'Buttons',
    text: 'One primary button in a view, for the thing most people came to do. Outline for other choices, plain for tools, danger for deleting. Links that act like buttons use the same classes.',
    html: `<button class="button primary">Add a plan</button>
<button class="button outline">Duplicate</button>
<button class="button">Today</button>
<button class="button danger">Delete</button>
<button class="button outline" disabled>Move up</button>
<a class="button primary large" href="#buttons">Try it</a>`,
  },
  {
    id: 'fields', title: 'Fields',
    text: 'The label wraps its field. Every field in the app saves when you leave it, so there is no Save button to forget.',
    html: `<label class="field">Title<input value="Lisbon and Porto"></label>
<label class="field">Layer<select><option>Travel</option><option>Home</option></select></label>
<label class="field">Notes<textarea>Train between cities on the 13th.</textarea></label>`,
  },
  {
    id: 'checkboxes', title: 'Checkboxes',
    text: 'Add a small line underneath when the choice affects other people.',
    html: `<label class="check"><input type="checkbox" checked>All day</label>
<label class="check"><input type="checkbox"><span>Private<small>Only devices that can edit see it.</small></span></label>`,
  },
  {
    id: 'marker', title: 'Marker',
    text: 'A swipe of highlighter. It marks today on the board and the current choice elsewhere, and nothing else.',
    html: `<span class="marker">13</span>
<a class="marker" href="#marker" aria-current="page">Guide</a>`,
  },
  {
    id: 'swatches', title: 'Swatches',
    text: 'A bar beside a plan, a block beside the name of a layer. The color is never the only sign: a name always goes with it.',
    html: `<span class="row"><span class="swatch" style="--swatch: #0b7a75"></span>Lisbon and Porto</span>
<span class="row"><span class="swatch block" style="--swatch: #2f5fd0"></span>Work</span>`,
  },
  {
    id: 'lists', title: 'Lists to choose from',
    text: 'Used by Add or find and by the list of plans that did not fit in a day.',
    html: `<ul class="menu items" role="listbox" aria-label="Example results">
  <li class="item" role="option" aria-selected="true"><span class="swatch" style="--swatch: #0b7a75"></span><span class="grow clip">Add "Lisbon trip"</span><span class="soft">12 to 19 March</span></li>
  <li class="item" role="option" aria-selected="false"><span class="grow clip">Go to March</span><span class="soft">Jump</span></li>
</ul>`,
  },
  {
    id: 'popups', title: 'Popups and messages',
    text: 'A popup explains and offers a next step. A message says what just happened, with Undo wherever it can be undone.',
    html: `<section class="popup">
  <h2>Your year is clear</h2>
  <p>Choose Add a plan and type something like "Lisbon trip 12-19 Mar #travel".</p>
  <div class="row"><button class="button primary">Add a plan</button><button class="button">Close</button></div>
</section>
<div class="toast"><span>Deleted Dentist</span><button class="link">Undo</button></div>`,
  },
  {
    id: 'tables', title: 'Tables and code',
    text: 'Wrap a table so that it scrolls by itself on a narrow screen.',
    html: `<div class="table"><table>
  <thead><tr><th>Do this</th><th>To</th></tr></thead>
  <tbody><tr><td>Scroll</td><td>Move around</td></tr><tr><td><kbd>Ctrl K</kbd></td><td>Add or find</td></tr></tbody>
</table></div>
<pre><code>npm run build</code></pre>`,
  },
];
