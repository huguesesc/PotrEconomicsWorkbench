source("src/science/potr_estimates.R")
set.seed(42)
d <- data.frame(id=factor(rep(1:20, each=4)), x=rnorm(80))
d$y <- 1 + 2*d$x + as.numeric(d$id) + rnorm(80)
root <- tempfile("potr-r-"); stopifnot(dir.create(root))
fit <- lm(y ~ x, data=d)
dest <- file.path(root,"lm")
file <- potr_export_lm(fit,dest,"OLS","synthetic rows","conditional association","y ~ x")
out <- read.csv(file)
stopifnot(nrow(out)==2L, isTRUE(all.equal(out$estimate,unname(coef(fit)))),
          isTRUE(all.equal(out$std_error,unname(coef(summary(fit))[,2]))),
          isTRUE(all.equal(out$ci_lower,unname(confint(fit)[,1]))))
stopifnot(inherits(try(potr_export_lm(fit,dest,"OLS","synthetic","association","y ~ x"),silent=TRUE),"try-error"))
cat("PASS base R lm: fitted values, SE, confidence intervals, no overwrite\n")
if ("--require-fixest" %in% commandArgs(trailingOnly=TRUE)) {
  stopifnot(requireNamespace("fixest",quietly=TRUE))
  fit <- fixest::feols(y ~ x | id,data=d,vcov=~id)
  file <- potr_export_fixest(fit,file.path(root,"fixest"),"FE","synthetic rows",
                             "within association","y ~ x | id",vcov=~id,inference="cluster id")
  out <- read.csv(file); co <- fixest::coeftable(fit,vcov=~id); ci <- as.matrix(confint(fit,vcov=~id))
  stopifnot(identical(out$term,rownames(co)),isTRUE(all.equal(out$estimate,unname(co[,1]))),
    isTRUE(all.equal(out$std_error,unname(co[,2]))),isTRUE(all.equal(out$ci_lower,unname(ci[,1]))),
    isTRUE(all.equal(out$ci_upper,unname(ci[,2]))))
  cat("PASS fixest ",as.character(packageVersion("fixest")),": actual clustered inference exported\n",sep="")
}
unlink(root,recursive=TRUE)
