// Shared footer for the exam pages. Keep it the same as the footer in vendors.html.
const footerMarkup = `
    <footer class="site-footer">
      <div class="container footer-main">
        <div class="footer-brand-col">
          <a class="brand footer-brand" href="/"
            ><span class="brand-mark"
              ><img src="/assets/images/exams-turbo-icon.png" alt="" aria-hidden="true"></span
            ><span
              ><span class="brand-exams">EXAMS</span
              ><span class="brand-turbo">TURBO</span></span
            ></a
          >
          <p>
           ExamsTurbo puts your IT certification prep in high gear. Explore vendors, study with exam PDFs and practice on our Exam Simulator, so you walk into exam day with confidence.
          </p>
          <div class="social-links">
            <a href="#" aria-label="LinkedIn"
              ><i class="fa-brands fa-linkedin-in"></i></a
            ><a href="#" aria-label="Instagram"
              ><i class="fa-brands fa-instagram"></i></a
            ><a href="#" aria-label="X"
              ><i class="fa-brands fa-x-twitter"></i
            ></a><a href="https://www.reddit.com/" target="_blank" rel="noopener noreferrer" aria-label="Reddit"
              ><i class="fa-brands fa-reddit-alien"></i></a
            ><a href="https://www.pinterest.com/" target="_blank" rel="noopener noreferrer" aria-label="Pinterest"
              ><i class="fa-brands fa-pinterest-p"></i></a
            ><a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" aria-label="YouTube"
              ><i class="fa-brands fa-youtube"></i></a
            >
          </div>
        </div>
        <div class="footer-col">
          <h3>QUICK LINKS</h3>
          <a href="/">Home</a><a href="/vendors/">Vendors</a
          ><a href="/blog/">Blog</a><a href="/community/">Community</a
          ><a href="/about/">About Us</a><a href="/contact/">Contact</a>
        </div>
        <div class="footer-col">
          <h3>COMPANY & LEGAL</h3>
          <a href="/privacy-policy/">Privacy Policy</a><a href="/terms-and-conditions/">Terms & Conditions</a
          ><a href="/refund-policy/">Refund Policy</a><a href="/digital-product-delivery/">Digital Product Delivery</a>
        </div>
        <div class="footer-col">
          <h3>OFFICE & SUPPORT</h3>
          <p>
            <i class="fa-solid fa-location-dot"></i> United States
          </p>
          <p><i class="fa-solid fa-envelope"></i> Support@examsturbo.com</p>
        </div>
        <div class="footer-newsletter">
          <h3>STAY IN THE LOOP</h3>
          <p>Get updates about new providers and learning resources.</p>
          <form id="newsletterForm">
            <label class="visually-hidden" for="newsletterEmail"
              >Email address</label
            >
            <div class="newsletter-input">
              <input
                id="newsletterEmail"
                type="email"
                placeholder="Your email address"
                required
              /><button type="submit" aria-label="Subscribe">
                <i class="fa-solid fa-arrow-right"></i>
              </button>
            </div>
            <small id="newsletterMessage">No spam. Unsubscribe anytime.</small>
          </form>
          <div class="secure-note">
           
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <div class="container footer-bottom-inner">
          <span
            >© <span id="currentYear"></span> ExamsTurbo. All rights
            reserved.</span
          ><span class="payment-methods"
            ><i class="fa-brands fa-cc-visa"></i
            ><i class="fa-brands fa-cc-mastercard"></i
            ><i class="fa-brands fa-cc-paypal"></i
            ><i class="fa-solid fa-lock"></i> Secure checkout</span
          >
        </div>
      </div>
    </footer>`;

export function initFooter() {
  const main = document.querySelector("main");
  if (!main || document.querySelector(".site-footer")) return;
  main.insertAdjacentHTML("afterend", footerMarkup);
  document.getElementById("currentYear").textContent = new Date().getFullYear();
}
