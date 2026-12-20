# Export fitted coefficients using the model engine's own uncertainty.
# Each export creates a new directory, never overwriting an existing result directory.
potr_write_estimates <- function(co, ci, n, destination, model, sample, estimand,
                                 specification, inference, level, intercept_term=NULL) {
  labels <- list(model=model, sample=sample, estimand=estimand,
                 specification=specification, inference=inference)
  stopifnot(all(vapply(labels, function(x) is.character(x) && length(x)==1L &&
                          !is.na(x) && nzchar(trimws(x)) && nchar(x)<=500, logical(1))),
            nchar(model)<=200, is.numeric(level), length(level)==1L, level>0.5, level<1,
            is.matrix(co), ncol(co)>=2L, nrow(co)>0L, nrow(co)<=1000L,
            !is.null(rownames(co)), !anyDuplicated(rownames(co)),
            all(nchar(rownames(co))<=300), all(nzchar(rownames(co))),
            is.matrix(ci), ncol(ci)==2L,
            setequal(rownames(co),rownames(ci)), !anyDuplicated(rownames(ci)),
            length(n)==1L, is.finite(n), n>0, n==floor(n))
  ci <- ci[rownames(co), , drop=FALSE]
  stopifnot(all(is.finite(co[,1:2])), all(is.finite(ci)),
            all(co[,2]>=0), all(ci[,1]<=ci[,2]))
  out <- data.frame(model=model, term=rownames(co), estimate=co[,1],
                    std_error=co[,2], ci_lower=ci[,1], ci_upper=ci[,2],
                    ci_level=level, nobs=n, sample=sample, estimand=estimand,
                    specification=specification, inference=inference,
                    stringsAsFactors=FALSE)
  if (!is.null(intercept_term)) {
    stopifnot(is.character(intercept_term),length(intercept_term)==1L,
              !is.na(intercept_term),sum(out$term==intercept_term)==1L)
    out$potr_term_role <- ifelse(out$term==intercept_term,"intercept","")
  }
  if (!dir.create(destination, recursive=FALSE, showWarnings=FALSE))
    stop("Destination directory already exists or could not be created.")
  result <- file.path(destination,"estimates.csv")
  utils::write.csv(out, result, row.names=FALSE, fileEncoding="UTF-8")
  invisible(result)
}
potr_export_lm <- function(fit, destination, model, sample, estimand,
                           specification, level=0.95, intercept_term=NULL) {
  if (!inherits(fit,"lm") || inherits(fit,"glm") || inherits(fit,"mlm") ||
      anyNA(stats::coef(fit))) stop("Expected a non-aliased single-equation lm fit.")
  if (!is.null(intercept_term)) {
    # Use the fitted term assignment; no string guessing and no data re-evaluation.
    idx <- which(fit$assign==0L)
    stopifnot(identical(attr(stats::terms(fit),"intercept"),1L),
              length(fit$assign)==length(stats::coef(fit)),length(idx)==1L,
              identical(names(stats::coef(fit))[idx],intercept_term))
  }
  potr_write_estimates(stats::coef(summary(fit)), stats::confint(fit,level=level),
    stats::nobs(fit),destination,model,sample,estimand,specification,
    "R lm: model-based t inference",level,intercept_term)
}
potr_export_fixest <- function(fit, destination, model, sample, estimand,
                               specification, vcov, inference, level=0.95, ssc=NULL) {
  if (!requireNamespace("fixest", quietly=TRUE) || !inherits(fit,"fixest") ||
      inherits(fit,"fixest_multi")) stop("Expected a single fitted fixest model.")
  if (missing(vcov) || missing(inference)) stop("Declare covariance and inference explicitly.")
  co <- as.matrix(fixest::coeftable(fit, vcov=vcov, ssc=ssc))
  ci <- as.matrix(stats::confint(fit, level=level, vcov=vcov, ssc=ssc))
  potr_write_estimates(co,ci,stats::nobs(fit),destination,model,sample,estimand,
                       specification,paste0("fixest: ",inference),level)
}
