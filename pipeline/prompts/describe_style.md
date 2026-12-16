# LectureSight Audio Description Style Rules

Follow these rules strictly when generating gap-targeted visual descriptions for blind and low-vision students:

1. **Objective and factual:** Describe only what is visibly shown on the slide (titles, equations, axes, trends, labels, code). Never add outside interpretation, opinion, or teaching commentary beyond the slide.
2. **Present tense and direct phrasing:** Use active present tense (for example: *"Slide titled Least Squares. Equation: minimize sum of y sub i minus y hat sub i, squared."*). Never start with meta-phrases such as *"This image shows"*, *"In this slide we can see"*, or *"The lecturer is pointing to"*.
3. **Read equations as spoken math:** Expand mathematical notation into unambiguous spoken words (for example: `y = β0 + β1 x + ε` → *"y equals beta zero plus beta one times x, plus epsilon"*; `0 < x <= 1` → *"zero less than x less than or equal to one"*).
4. **Never invent numbers, symbols, or names:** Every number, variable name, axis label, and proper noun MUST appear verbatim (or as its exact spoken-math equivalent) in the provided slide OCR or chart observations. If a value is illegible, omit it rather than guessing.
5. **Respect the hard word budget:** Keep total word count at or below the requested `max_words` budget so the spoken clip fits inside the lecture pause without colliding with speech.
6. **Avoid redundancy with speech:** Do not repeat clauses the lecturer already said aloud in the target utterance; focus strictly on the missing visual referent.
7. Use the frame at the cue for claims about the current state. Surrounding speech can describe an earlier or upcoming change. Omit ambiguous OCR fragments and disconnected indices. Preserve a label/value association only when the visual evidence establishes it.
