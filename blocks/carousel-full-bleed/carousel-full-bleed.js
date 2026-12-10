import { fetchPlaceholders } from '../../scripts/placeholders.js';
import { createOptimizedPicture } from '../../scripts/aem.js';

const BLOCK = 'carousel-full-bleed';

function optimizePictures(scope, eager) {
  scope.querySelectorAll('picture > img').forEach((img) => {
    const url = new URL(img.src, window.location.href);
    if (url.origin !== window.location.origin || /\.svg$/i.test(url.pathname)) return;
    img.closest('picture').replaceWith(createOptimizedPicture(img.src, img.alt, eager, [
      { media: '(min-width: 900px)', width: '1600' },
      { width: '750' },
    ]));
  });
}

function updateActiveSlide(slide) {
  const block = slide.closest(`.${BLOCK}`);
  const slideIndex = parseInt(slide.dataset.slideIndex, 10);
  block.dataset.activeSlide = slideIndex;

  block.querySelectorAll(`.${BLOCK}-slide`).forEach((aSlide, idx) => {
    aSlide.setAttribute('aria-hidden', idx !== slideIndex);
    aSlide.querySelectorAll('a').forEach((link) => {
      if (idx !== slideIndex) link.setAttribute('tabindex', '-1');
      else link.removeAttribute('tabindex');
    });
  });

  block.querySelectorAll(`.${BLOCK}-indicator`).forEach((indicator, idx) => {
    const button = indicator.querySelector('button');
    if (idx !== slideIndex) {
      button.removeAttribute('disabled');
      button.removeAttribute('aria-current');
    } else {
      button.setAttribute('disabled', true);
      button.setAttribute('aria-current', true);
    }
  });
}

function showSlide(block, slideIndex = 0) {
  const slides = block.querySelectorAll(`.${BLOCK}-slide`);
  let realSlideIndex = slideIndex < 0 ? slides.length - 1 : slideIndex;
  if (slideIndex >= slides.length) realSlideIndex = 0;
  const activeSlide = slides[realSlideIndex];

  activeSlide.querySelectorAll('a').forEach((link) => link.removeAttribute('tabindex'));
  block.querySelector(`.${BLOCK}-slides`).scrollTo({
    top: 0,
    left: activeSlide.offsetLeft,
    behavior: 'smooth',
  });
}

function bindEvents(block) {
  block.querySelectorAll(`.${BLOCK}-indicator button`).forEach((button) => {
    button.addEventListener('click', (e) => {
      const indicator = e.currentTarget.parentElement;
      showSlide(block, parseInt(indicator.dataset.targetSlide, 10));
    });
  });

  block.querySelector(`.${BLOCK}-prev`).addEventListener('click', () => {
    showSlide(block, parseInt(block.dataset.activeSlide || 0, 10) - 1);
  });
  block.querySelector(`.${BLOCK}-next`).addEventListener('click', () => {
    showSlide(block, parseInt(block.dataset.activeSlide || 0, 10) + 1);
  });

  const slideObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) updateActiveSlide(entry.target);
    });
  }, { threshold: 0.5 });
  block.querySelectorAll(`.${BLOCK}-slide`).forEach((slide) => slideObserver.observe(slide));
}

function isMediaCell(cell) {
  return !!cell.querySelector('picture')
    && !cell.querySelector('h1, h2, h3, h4, h5, h6, a')
    && !cell.textContent.trim();
}

function decorateContent(content) {
  const kids = [...content.children];
  const headingIdx = kids.findIndex((el) => /^H[1-6]$/.test(el.tagName));
  kids.forEach((el, idx) => {
    if (el.tagName !== 'P') return;
    const beforeHeading = idx < headingIdx;
    if (beforeHeading && !el.querySelector('a, picture')) {
      el.classList.add(`${BLOCK}-eyebrow`);
      return;
    }
    const links = el.querySelectorAll('a');
    if (links.length
      && [...links].map((a) => a.textContent).join('').trim() === el.textContent.trim()) {
      el.classList.add(`${BLOCK}-cta`);
    }
  });
}

function createSlide(row, slideIndex, carouselId, eager) {
  const slide = document.createElement('li');
  slide.dataset.slideIndex = slideIndex;
  slide.id = `${BLOCK}-${carouselId}-slide-${slideIndex}`;
  slide.classList.add(`${BLOCK}-slide`);

  const cells = [...row.querySelectorAll(':scope > div')];
  const mediaCell = cells.find(isMediaCell);
  const image = document.createElement('div');
  image.className = `${BLOCK}-slide-image`;
  const content = document.createElement('div');
  content.className = `${BLOCK}-slide-content`;

  if (mediaCell) image.append(...mediaCell.querySelectorAll('picture'));
  cells.filter((c) => c !== mediaCell).forEach((c) => content.append(...c.childNodes));

  optimizePictures(image, eager);
  decorateContent(content);

  if (image.children.length) slide.append(image);
  else slide.classList.add('no-image');
  slide.append(content);

  const labeledBy = content.querySelector('h1, h2, h3, h4, h5, h6');
  if (labeledBy) {
    if (!labeledBy.id) labeledBy.id = `${slide.id}-title`;
    slide.setAttribute('aria-labelledby', labeledBy.id);
  }
  return slide;
}

let carouselId = 0;

/**
 * loads and decorates the block
 * @param {Element} block The block element
 */
export default async function decorate(block) {
  carouselId += 1;
  block.id = `${BLOCK}-${carouselId}`;
  const rows = [...block.querySelectorAll(':scope > div')];
  const isSingleSlide = rows.length < 2;
  const placeholders = await fetchPlaceholders();

  block.setAttribute('role', 'region');
  const { carousel: roleDescription } = placeholders;
  block.setAttribute('aria-roledescription', roleDescription || 'Carousel');

  const container = document.createElement('div');
  container.className = `${BLOCK}-slides-container`;
  const slidesWrapper = document.createElement('ul');
  slidesWrapper.className = `${BLOCK}-slides`;

  let indicators;
  if (!isSingleSlide) {
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', placeholders.carouselSlideControls || 'Carousel Slide Controls');
    indicators = document.createElement('ol');
    indicators.className = `${BLOCK}-indicators`;
    nav.append(indicators);
    block.append(nav);

    const buttons = document.createElement('div');
    buttons.className = `${BLOCK}-navigation`;
    buttons.innerHTML = `
      <button type="button" class="${BLOCK}-prev" aria-label="${placeholders.previousSlide || 'Previous Slide'}"></button>
      <button type="button" class="${BLOCK}-next" aria-label="${placeholders.nextSlide || 'Next Slide'}"></button>
    `;
    container.append(buttons);
  }

  const section = block.closest('.section');
  const firstSection = !section || !section.previousElementSibling;

  rows.forEach((row, idx) => {
    slidesWrapper.append(createSlide(row, idx, carouselId, firstSection && idx === 0));
    if (indicators) {
      const indicator = document.createElement('li');
      indicator.className = `${BLOCK}-indicator`;
      indicator.dataset.targetSlide = idx;
      indicator.innerHTML = `<button type="button" aria-label="${placeholders.showSlide || 'Show Slide'} ${idx + 1} ${placeholders.of || 'of'} ${rows.length}"></button>`;
      indicators.append(indicator);
    }
    row.remove();
  });

  container.append(slidesWrapper);
  block.prepend(container);

  if (!isSingleSlide) bindEvents(block);
}
