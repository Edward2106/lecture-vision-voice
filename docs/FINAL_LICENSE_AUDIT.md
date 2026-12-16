# Final licensing audit

## Model, inference and output distinctions

| Component | Weights or original materials | Inference | Generated outputs | Release decision |
|---|---|---|---|---|
| Qwen2.5-3B-Instruct | Research-license terms apply to covered model materials and derivatives, including required license and notice on redistribution | Research and evaluation permission is stated. Commercial model use requires a separate license | The license does not expressly place every generated sentence under its redistribution clause. Its output-related model-training attribution provision has a narrower purpose | Keep weights excluded. Review intended model use separately from lecture-output copyright |
| Piper lessac-medium | Voice card points to a restricted research dataset. Exact ONNX revision/hash was not retained in the experiment bundle | Code licensing and voice permission are separate. Current evidence cannot close the exact-voice audit | The cited dataset definition lists supplied recordings and annotations. It does not explicitly define every newly synthesized utterance as Materials | Public WAV clearance remains unresolved, rather than inferred solely from dataset restrictions |
| Wikimedia lectures | Both file pages offer CC BY-SA 3.0. Embedded illustrations and branding need component mapping | Offline processing fits the licensed copying/adaptation permissions subject to applicable rights | Excerpts, faithful captions, adapted slides and descriptions derived from the lecture need source attribution and applicable adaptation licensing | Private real packs retained pending full component and voice clearance |
| Harvard research excerpt | CC BY-NC-SA 4.0 research approval recorded | Existing noncommercial research scope | Applicable adaptations retain the original terms | Private only |

The exact Qwen revision recorded for all D3 runs is aa8e72537993ba99e69dfaafa59ed015b17504d1. The ASR snapshot directory is 536b0662742c02347bc0e980a01041f333bce120. Qwen redistribution obligations concern its defined Materials. Generated text may independently incorporate lecture copyright. No public model weights are included. [Revision-specific license](https://huggingface.co/Qwen/Qwen2.5-3B-Instruct/raw/aa8e72537993ba99e69dfaafa59ed015b17504d1/LICENSE)

The Lessac card currently links a research agreement for the training dataset. The exact downloaded voice commit is absent from the saved provenance, so main-branch metadata cannot prove its revision. No automatic legal conclusion about generated WAVs follows from the dataset license alone. Obtain a checkpoint-specific grant or rights-holder clarification covering inference and output distribution before public WAV release. This corrects the earlier broad statement in PHASE_D_LICENSE_REVIEW.md. [Voice card](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD) · [Dataset terms](https://www.cstr.ed.ac.uk/projects/blizzard/2013/lessac_blizzard2013/license.html)

## Lecture adaptation obligations

For covered CC BY-SA 3.0 adaptations preserve author/title/source, license link and required notices, identify edits and use the same or compatible adaptation license. ShareAlike applies to the adaptation, while separately licensed source code keeps its own terms. Preserve credits for independently licensed components and avoid additional restrictions on the licensed material. Public performance also falls within the license scope. Rights the uploader does not control remain outside its grant. [Official legal code](https://creativecommons.org/licenses/by-sa/3.0/legalcode)

Jaccard PDF page 10 credits a synoptic illustration and angle diagram. Graph PDF page 18 lists mixed Commons, Flickr and KONECT assets. The selected excerpts omit the overview and closing portrait, but header artwork and branding attribution have not been fully resolved. Their detailed credit pages and source file records are preserved privately. These omissions do not invalidate the entire CC grant, but leave the complete-pack distribution check unfinished. [Jaccard source](https://commons.wikimedia.org/wiki/File:Jaccard-Similarity-for-Sets.pdf) · [Graph source](https://commons.wikimedia.org/wiki/File:Linear_Algebra_for_graphs.pdf)

## Public demo decision

No complete real lecture pack has sufficient verified rights for this release. The existing project-created demo-mock remains visibly marked mock and retains its declared CC BY 4.0 terms. It contains diagrams and player controls, with missing media feedback. It cannot demonstrate a complete real-inference video/audio pack. Full real functionality remains available through the private localhost preview. Publishing the real demonstration requires resolution of the above asset and voice questions. Aggregate experimental numbers can be shown with visible provisional-reference labels, without reproducing source lecture content.

## Questions to resolve

1. Identify the exact Lessac ONNX file/revision and its checkpoint/output grant.
2. Map remaining header/branding assets to their original license and author.
3. Confirm the intended public/prize demonstration use of model and voice outputs where the grants remain unclear.
4. Approve the resulting public pack inventory before deployment.

No author outreach or external license acceptance was performed.
